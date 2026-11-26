-- ═══════════════════════════════════════════════════════════════════
-- Trazabilidad documental en firme (26-nov-2026) — Garana SIG
-- Ejecutar completo en Supabase → SQL Editor → New query → Run
--
-- 1. Estado 'obsolete' + vínculos "reemplaza a" / "reemplazado por"
-- 2. Bitácora de eventos de documentos (document_event)
-- 3. Al aprobar: formatos vinculados pasan al doc nuevo; el reemplazado → obsoleto
-- 4. Bitácora del interruptor de trazabilidad + función con motivo obligatorio
-- 5. Con trazabilidad activa, los códigos nuevos no reutilizan huecos
-- ═══════════════════════════════════════════════════════════════════

BEGIN;

ALTER TABLE public.document DROP CONSTRAINT document_status_check;
ALTER TABLE public.document ADD CONSTRAINT document_status_check
  CHECK (status::text = ANY (ARRAY['draft','pending_approval','published','archived','obsolete']));

ALTER TABLE public.document
  ADD COLUMN IF NOT EXISTS replaces_document_id    uuid REFERENCES public.document(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS replaced_by_document_id uuid REFERENCES public.document(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS obsolete_at             timestamptz,
  ADD COLUMN IF NOT EXISTS obsolete_reason         text;
CREATE INDEX IF NOT EXISTS idx_document_replaces    ON public.document(replaces_document_id);
CREATE INDEX IF NOT EXISTS idx_document_replaced_by ON public.document(replaced_by_document_id);

CREATE TABLE IF NOT EXISTS public.document_event (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.document(id) ON DELETE CASCADE,
  event_type  text NOT NULL CHECK (event_type IN
               ('carga_inicial_archivo','reemplazo_solicitado','reemplazo_aprobado','obsoleto','version_aprobada')),
  detail      text,
  related_document_id uuid REFERENCES public.document(id) ON DELETE SET NULL,
  created_by  uuid REFERENCES public.profile(id) DEFAULT auth.uid(),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_document_event_doc ON public.document_event(document_id, created_at DESC);
ALTER TABLE public.document_event ENABLE ROW LEVEL SECURITY;
CREATE POLICY document_event_select ON public.document_event FOR SELECT TO authenticated USING (true);
CREATE POLICY document_event_insert ON public.document_event FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid());

CREATE OR REPLACE FUNCTION public.document_on_publish()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old record;
BEGIN
  IF NEW.status = 'published' AND OLD.status IS DISTINCT FROM 'published' THEN
    IF NEW.parent_document_id IS NOT NULL THEN
      UPDATE formato_vinculado SET document_id = NEW.id, updated_at = now()
       WHERE document_id = NEW.parent_document_id;
      INSERT INTO document_event (document_id, event_type, detail, related_document_id, created_by)
      VALUES (NEW.id, 'version_aprobada', 'Versión v' || NEW.version || ' aprobada', NEW.parent_document_id, auth.uid());
    END IF;
    IF NEW.replaces_document_id IS NOT NULL THEN
      SELECT id, code, version INTO v_old FROM document WHERE id = NEW.replaces_document_id;
      UPDATE document
         SET status = 'obsolete',
             replaced_by_document_id = NEW.id,
             obsolete_at = now(),
             obsolete_reason = 'Reemplazado por ' || NEW.code || ' v' || NEW.version ||
                               coalesce('. Motivo: ' || NEW.change_reason, ''),
             updated_at = now()
       WHERE id = NEW.replaces_document_id;
      UPDATE formato_vinculado SET document_id = NEW.id, updated_at = now()
       WHERE document_id = NEW.replaces_document_id;
      INSERT INTO document_event (document_id, event_type, detail, related_document_id, created_by) VALUES
        (NEW.replaces_document_id, 'obsoleto',
         'Reemplazado por ' || NEW.code || ' v' || NEW.version || coalesce('. Motivo: ' || NEW.change_reason, ''),
         NEW.id, auth.uid()),
        (NEW.id, 'reemplazo_aprobado', 'Reemplaza a ' || v_old.code || ' v' || v_old.version,
         NEW.replaces_document_id, auth.uid());
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trigger_document_on_publish ON public.document;
CREATE TRIGGER trigger_document_on_publish
  AFTER UPDATE OF status ON public.document
  FOR EACH ROW EXECUTE FUNCTION public.document_on_publish();

CREATE TABLE IF NOT EXISTS public.system_setting_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key         text NOT NULL,
  old_value   jsonb,
  new_value   jsonb,
  reason      text,
  changed_by  uuid REFERENCES public.profile(id),
  changed_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.system_setting_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY system_setting_log_select ON public.system_setting_log FOR SELECT TO authenticated
  USING (is_admin(auth.uid()) OR is_gerencia(auth.uid()));

CREATE OR REPLACE FUNCTION public.log_system_setting_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.value IS DISTINCT FROM OLD.value THEN
    INSERT INTO system_setting_log (key, old_value, new_value, reason, changed_by)
    VALUES (NEW.key, OLD.value, NEW.value, nullif(current_setting('app.change_reason', true), ''), auth.uid());
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trigger_log_system_setting ON public.system_setting;
CREATE TRIGGER trigger_log_system_setting AFTER UPDATE ON public.system_setting
  FOR EACH ROW EXECUTE FUNCTION public.log_system_setting_change();

CREATE OR REPLACE FUNCTION public.set_document_traceability(p_enabled boolean, p_reason text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Solo el administrador puede cambiar la trazabilidad';
  END IF;
  IF NOT p_enabled AND coalesce(trim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'Para desactivar la trazabilidad debes indicar el motivo';
  END IF;
  PERFORM set_config('app.change_reason', coalesce(p_reason, ''), true);
  UPDATE system_setting SET value = to_jsonb(p_enabled), updated_by = auth.uid(), updated_at = now()
   WHERE key = 'document_traceability';
  RETURN p_enabled;
END $$;
REVOKE ALL ON FUNCTION public.set_document_traceability(boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_document_traceability(boolean, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_next_document_code(p_document_type text, p_department text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_prefix TEXT;
  v_next   INTEGER;
  v_traz   BOOLEAN;
BEGIN
  IF p_document_type IS NULL OR p_department IS NULL THEN
    RAISE EXCEPTION 'Tipo de documento y departamento son requeridos';
  END IF;
  v_prefix := UPPER(TRIM(p_document_type)) || '-' || UPPER(TRIM(p_department));
  SELECT (value)::text = 'true' INTO v_traz FROM system_setting WHERE key = 'document_traceability';
  v_traz := coalesce(v_traz, true);
  IF v_traz THEN
    SELECT coalesce(MAX(CAST(SUBSTRING(d.code FROM '^[A-Z]+-[A-Z]+-([0-9]+)$') AS INTEGER)), 0) + 1
      INTO v_next FROM document d
     WHERE d.code ~ '^[A-Z]+-[A-Z]+-[0-9]+$' AND d.code LIKE v_prefix || '-%';
  ELSE
    SELECT MIN(n) INTO v_next FROM generate_series(1, 999) AS n
     WHERE NOT EXISTS (
       SELECT 1 FROM document d
        WHERE d.code ~ '^[A-Z]+-[A-Z]+-[0-9]+$' AND d.code LIKE v_prefix || '-%'
          AND CAST(SUBSTRING(d.code FROM '^[A-Z]+-[A-Z]+-([0-9]+)$') AS INTEGER) = n);
  END IF;
  IF v_next IS NULL OR v_next > 999 THEN
    RAISE EXCEPTION 'No hay códigos disponibles para el prefijo %', v_prefix;
  END IF;
  RETURN v_prefix || '-' || LPAD(v_next::TEXT, 2, '0');
END;
$function$;

COMMIT;
