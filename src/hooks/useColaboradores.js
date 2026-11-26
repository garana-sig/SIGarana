// src/hooks/useColaboradores.js
// ═══════════════════════════════════════════════════════════════════
// Hook de datos — SST y Bienestar → pestaña "Datos Colaboradores"
//
// Tablas:
//   ec_empleado          → lista ÚNICA de colaboradores (compartida con
//                          Evaluación de Competencias). Aquí solo se
//                          crea / edita; NUNCA se elimina desde esta pestaña.
//   colaborador_ficha    → 1:1 datos personales, contrato, seg. social, tallas, foto
//   colaborador_salario  → 1:1 salario + banco + n.° cuenta (RLS propia: permiso :salario)
//   colaborador_hijo     → 1:N hijos
//   colaborador_salud    → 1:1 peso, estatura, medicamentos, enfermedades, alergias (permiso :salud)
//   colaborador_examen   → 1:N exámenes ocupacionales y seguimiento (permiso :salud)
// Bucket: colaboradores-fotos (PRIVADO) → createSignedUrls
//
// Reglas aplicadas (technical-learnings):
//   - Hard DELETE, nunca soft-delete.
//   - UPDATE sin .select() encadenado.
//   - Fechas date-only → parseLocalDate (Colombia UTC-5).
//   - Foto se sube ANTES del insert de la ficha.
//
// Terminar contrato: RPC colab_terminar_contrato (permiso :terminar o :edit) → retira y
// encola correos a SST (examen de egreso) y contabilidad (liquidación); luego se
// dispara la función colaboradores-alerts para enviarlos de inmediato.
// Retiro: ficha.is_active=false + fecha_retiro, y además ec_empleado.is_active=false
// (deja de salir en Competencias). Reactivar NO reactiva en Competencias.
// ═══════════════════════════════════════════════════════════════════

import { useState, useCallback } from 'react';
import { supabase } from '@/lib/supabase';

const BUCKET = 'colaboradores-fotos';

// ─── Catálogos ─────────────────────────────────────────────────────
export const DEPARTAMENTOS     = ['Operativo', 'Administrativo'];   // CHECK de ec_empleado
export const TIPOS_CONTRATO    = ['Indefinido', 'Fijo', 'Obra o labor', 'Aprendizaje', 'Prestación de servicios'];
export const ESTADOS_CIVILES   = ['Soltero(a)', 'Casado(a)', 'Cohabitante legal', 'Divorciado(a)', 'Viudo(a)'];
export const TIPOS_SANGRE      = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];
export const NIVELES_EDUCATIVOS = ['Primaria', 'Bachillerato', 'Técnico', 'Tecnólogo', 'Profesional', 'Posgrado'];
export const TIPOS_EXAMEN      = ['Ingreso', 'Periódico', 'Retiro', 'Optometría', 'Espirometría', 'Audiometría', 'Complementario', 'Otro'];
export const PARENTESCOS       = ['Madre', 'Padre', 'Esposo(a)', 'Compañero(a)', 'Hijo(a)', 'Hermano(a)', 'Otro'];

// Días antes del fin de contrato para mostrar aviso
export const DIAS_AVISO_CONTRATO = 30;
export const MOTIVOS_RETIRO = ['Despido', 'Renuncia', 'Terminación de obra o labor', 'Vencimiento del contrato', 'Mutuo acuerdo', 'Otro'];

// ─── Helpers de fecha (date-only, sin desfase UTC) ─────────────────
export function parseLocalDate(s) {
  if (!s) return null;
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

export function fmtFecha(s) {
  const d = parseLocalDate(s);
  if (!d) return '—';
  return d.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function hoyISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function hoy0() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Edad en años cumplidos (o null). */
export function calcularEdad(fechaISO) {
  const f = parseLocalDate(fechaISO);
  if (!f) return null;
  const h = hoy0();
  let e = h.getFullYear() - f.getFullYear();
  if (h.getMonth() < f.getMonth() || (h.getMonth() === f.getMonth() && h.getDate() < f.getDate())) e--;
  return e < 0 ? 0 : e;
}

/** Edad de un hijo: por fecha si existe; si no, la registrada. */
export function edadHijo(h) {
  const e = calcularEdad(h?.fecha_nacimiento);
  return e ?? (h?.edad_registrada ?? null);
}

/** Texto de antigüedad: "3 años 2 meses" / "5 meses". */
export function antiguedad(fechaISO) {
  const f = parseLocalDate(fechaISO);
  if (!f) return null;
  const h = hoy0();
  let meses = (h.getFullYear() - f.getFullYear()) * 12 + (h.getMonth() - f.getMonth());
  if (h.getDate() < f.getDate()) meses--;
  if (meses < 0) return null;
  const a = Math.floor(meses / 12), m = meses % 12;
  if (a === 0) return m <= 0 ? 'Menos de 1 mes' : `${m} ${m === 1 ? 'mes' : 'meses'}`;
  return `${a} ${a === 1 ? 'año' : 'años'}${m ? ` ${m} ${m === 1 ? 'mes' : 'meses'}` : ''}`;
}

/** Días hasta una fecha (negativo = vencida). */
export function diasHasta(fechaISO) {
  const f = parseLocalDate(fechaISO);
  if (!f) return null;
  return Math.round((f - hoy0()) / 86400000);
}

/** IMC y clasificación OMS (peso kg, estatura cm). */
export function calcularIMC(pesoKg, estaturaCm) {
  const p = Number(pesoKg), e = Number(estaturaCm) / 100;
  if (!p || !e) return null;
  const v = Math.round((p / (e * e)) * 10) / 10;
  const cat = v < 18.5 ? 'Bajo peso' : v < 25 ? 'Normal' : v < 30 ? 'Sobrepeso' : 'Obesidad';
  return { valor: v, categoria: cat };
}

/** ¿Cumple años en el mes actual? */
export function cumpleEsteMes(fechaISO) {
  const f = parseLocalDate(fechaISO);
  return !!f && f.getMonth() === new Date().getMonth();
}

/** Estado del contrato para la tarjeta: null | 'vence' | 'vencido'. */
export function estadoContrato(ficha) {
  const d = diasHasta(ficha?.fecha_fin_contrato);
  if (d === null) return null;
  if (d < 0) return 'vencido';
  if (d <= DIAS_AVISO_CONTRATO) return 'vence';
  return null;
}

export function iniciales(nombre) {
  return String(nombre || '')
    .trim().split(/\s+/).filter(Boolean).slice(0, 2)
    .map((p) => p[0]).join('').toUpperCase();
}

// ─── Compresión de foto en el navegador (máx 800px, JPEG 0.85) ────
async function comprimirImagen(fileOrBlob, maxLado = 800, calidad = 0.85) {
  const url = URL.createObjectURL(fileOrBlob);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const escala = Math.min(1, maxLado / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width  = Math.round(img.width * escala);
    canvas.height = Math.round(img.height * escala);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', calidad));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function friendlyError(e) {
  const msg = e?.message || '';
  if (e?.code === '23505') {
    if (/cedula/i.test(msg)) return 'Ya existe un colaborador con esa cédula.';
    if (/codigo/i.test(msg)) return 'Ya existe un colaborador con ese código.';
    return 'Ya existe un registro con esos datos.';
  }
  if (e?.code === '23514') return 'Hay un dato con un valor no permitido. Revisa el formulario.';
  if (e?.code === '42501' || /row-level security/i.test(msg)) return 'No tienes permiso para realizar esta acción.';
  return msg || 'Error inesperado.';
}

// ─── Limpieza de payloads ──────────────────────────────────────────
const t = (v) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim());
const soloDigitos = (v) => String(v || '').replace(/\D/g, '');

function buildEmpleadoPayload(d) {
  return {
    cedula:          soloDigitos(d.cedula),
    nombre_completo: String(d.nombre_completo || '').trim().replace(/\s+/g, ' ').toUpperCase(),
    cargo:           t(d.cargo),
    departamento:    DEPARTAMENTOS.includes(d.departamento) ? d.departamento : 'Operativo',
    fecha_ingreso:   d.fecha_ingreso || null,
  };
}

function buildFichaPayload(d) {
  return {
    codigo:                         t(d.codigo)?.toUpperCase() ?? null,
    rut:                            t(d.rut),
    numero_contrato:                t(d.numero_contrato),
    fondo_cesantias:                t(d.fondo_cesantias),
    fecha_nacimiento:               d.fecha_nacimiento || null,
    estado_civil:                   t(d.estado_civil),
    tipo_sangre:                    t(d.tipo_sangre),
    nivel_educativo:                t(d.nivel_educativo),
    celular:                        t(d.celular),
    email:                          t(d.email)?.toLowerCase() ?? null,
    direccion:                      t(d.direccion),
    municipio:                      t(d.municipio),
    contacto_emergencia_nombre:     t(d.contacto_emergencia_nombre),
    contacto_emergencia_parentesco: t(d.contacto_emergencia_parentesco),
    contacto_emergencia_telefono:   t(d.contacto_emergencia_telefono),
    tipo_contrato:                  t(d.tipo_contrato),
    fecha_inicio_contrato:          d.fecha_inicio_contrato || null,
    fecha_fin_contrato:             d.fecha_fin_contrato || null,
    ubicacion:                      t(d.ubicacion),
    eps:                            t(d.eps),
    afp:                            t(d.afp),
    arl:                            t(d.arl),
    caja_compensacion:              t(d.caja_compensacion),
    fecha_afiliacion_arl:           d.fecha_afiliacion_arl || null,
    fecha_examen_ingreso:           d.fecha_examen_ingreso || null,
    fecha_proximo_examen:           d.fecha_proximo_examen || null,
    talla_camisa:                   t(d.talla_camisa),
    talla_pantalon:                 t(d.talla_pantalon),
    talla_calzado:                  t(d.talla_calzado),
    observaciones:                  t(d.observaciones),
  };
}

function validar(d) {
  if (!String(d.nombre_completo || '').trim()) return 'El nombre es obligatorio.';
  const c = soloDigitos(d.cedula);
  if (!c) return 'La cédula es obligatoria.';
  if (c.length < 5 || c.length > 12) return 'La cédula no parece válida (5 a 12 dígitos).';
  if (d.fecha_inicio_contrato && d.fecha_fin_contrato && d.fecha_fin_contrato < d.fecha_inicio_contrato) {
    return 'La fecha de fin del contrato no puede ser anterior a la de inicio.';
  }
  for (const h of d.hijos || []) {
    if (!String(h.nombre || '').trim()) return 'Todos los hijos deben tener nombre.';
  }
  return null;
}

// ═══════════════════════════════════════════════════════════════════
export function useColaboradores() {
  const [colaboradores, setColaboradores] = useState([]);
  const [fotoUrls,      setFotoUrls]      = useState({});   // foto_path → signed url
  const [loading,       setLoading]       = useState(false);
  const [error,         setError]         = useState(null);

  // ── URLs firmadas (bucket privado, 1 hora) ────────────────────────
  const firmarFotos = useCallback(async (lista) => {
    const paths = lista.map((c) => c.ficha?.foto_path).filter(Boolean);
    if (!paths.length) { setFotoUrls({}); return; }
    const { data, error: e } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
    if (e) return; // sin foto no es error bloqueante
    const map = {};
    (data || []).forEach((x) => { if (x.signedUrl) map[x.path] = x.signedUrl; });
    setFotoUrls(map);
  }, []);

  // ── Carga: ec_empleado con ficha (inner) + hijos; salario aparte ──
  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data: emps, error: e1 } = await supabase
        .from('ec_empleado')
        .select(`
          id, cedula, nombre_completo, cargo, departamento, fecha_ingreso, is_active,
          ficha:colaborador_ficha!inner(*),
          hijos:colaborador_hijo(id, nombre, fecha_nacimiento, edad_registrada)
        `)
        .order('nombre_completo', { ascending: true });
      if (e1) throw e1;

      // Salario: si el usuario no tiene permiso, RLS devuelve [] (no es error)
      const { data: sal } = await supabase
        .from('colaborador_salario')
        .select('empleado_id, salario, banco, numero_cuenta');
      const salMap = {};
      (sal || []).forEach((s) => {
        salMap[s.empleado_id] = {
          salario: s.salario == null ? null : Number(s.salario),
          banco: s.banco, numero_cuenta: s.numero_cuenta,
        };
      });

      // Salud y exámenes: sin permiso :salud, RLS devuelve [] (no es error)
      const [{ data: sal2 }, { data: exs }] = await Promise.all([
        supabase.from('colaborador_salud').select('*'),
        supabase.from('colaborador_examen').select('*')
          .order('fecha', { ascending: false, nullsFirst: false })
          .order('created_at', { ascending: false }),
      ]);
      const saludMap = {};
      (sal2 || []).forEach((x) => { saludMap[x.empleado_id] = x; });
      const exMap = {};
      (exs || []).forEach((x) => { (exMap[x.empleado_id] ||= []).push(x); });

      const lista = (emps || []).map((e) => {
        const ficha = Array.isArray(e.ficha) ? e.ficha[0] : e.ficha;
        const hijos = (e.hijos || []).slice().sort((a, b) => (edadHijo(b) ?? -1) - (edadHijo(a) ?? -1));
        const pago = salMap[e.id] || null;
        return { ...e, ficha, hijos, pago, salario: pago?.salario ?? null,
          salud: saludMap[e.id] || null, examenes: exMap[e.id] || [] };
      });

      setColaboradores(lista);
      await firmarFotos(lista);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, [firmarFotos]);

  // ── Foto: subir (comprimida) / borrar ────────────────────────────
  const subirFoto = async (empleadoId, fileOrBlob) => {
    const blob = await comprimirImagen(fileOrBlob);
    const path = `${empleadoId}/foto_${Date.now()}.jpg`;
    const { error: e } = await supabase.storage.from(BUCKET)
      .upload(path, blob, { contentType: 'image/jpeg', upsert: false });
    if (e) throw e;
    return path;
  };

  const borrarFoto = async (path) => {
    if (!path) return;
    await supabase.storage.from(BUCKET).remove([path]); // si falla, solo queda huérfana
  };

  // ── Hijos: sincroniza la lista del formulario con la BD ───────────
  const syncHijos = async (empleadoId, hijosForm = [], hijosActuales = []) => {
    const formIds = new Set(hijosForm.filter((h) => h.id).map((h) => h.id));
    const aBorrar = hijosActuales.filter((h) => !formIds.has(h.id)).map((h) => h.id);
    if (aBorrar.length) {
      const { error: e } = await supabase.from('colaborador_hijo').delete().in('id', aBorrar);
      if (e) throw e;
    }
    for (const h of hijosForm) {
      const payload = {
        nombre:           String(h.nombre).trim(),
        fecha_nacimiento: h.fecha_nacimiento || null,
        edad_registrada:  h.fecha_nacimiento ? null
          : (h.edad_registrada === '' || h.edad_registrada == null ? null : Number(h.edad_registrada)),
      };
      if (h.id) {
        const { error: e } = await supabase.from('colaborador_hijo').update(payload).eq('id', h.id);
        if (e) throw e;
      } else {
        const { error: e } = await supabase.from('colaborador_hijo').insert({ empleado_id: empleadoId, ...payload });
        if (e) throw e;
      }
    }
  };

  // ── Salario + banco + cuenta: upsert / borrar ─────────────────────
  //    Solo si vienen definidos (el formulario los omite sin permiso :salario)
  const syncSalario = async (empleadoId, data) => {
    if (data.salario === undefined && data.banco === undefined && data.numero_cuenta === undefined) return;
    const salario = data.salario === '' || data.salario == null ? null : Number(data.salario);
    const banco = t(data.banco);
    const numero_cuenta = t(data.numero_cuenta)?.replace(/\s+/g, '') ?? null;
    if (salario === null && !banco && !numero_cuenta) {
      const { error: e } = await supabase.from('colaborador_salario').delete().eq('empleado_id', empleadoId);
      if (e) throw e;
      return;
    }
    const { error: e } = await supabase
      .from('colaborador_salario')
      .upsert({ empleado_id: empleadoId, salario, banco, numero_cuenta }, { onConflict: 'empleado_id' });
    if (e) throw e;
  };

  // ── Salud: upsert / borrar (solo si viene data.salud) ────────────
  const syncSalud = async (empleadoId, salud) => {
    if (salud === undefined) return; // sin permiso :salud
    const num = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')));
    let estatura = num(salud.estatura_cm);
    if (estatura && estatura < 3) estatura = Math.round(estatura * 100); // 1.63 → 163
    const payload = {
      peso_kg: num(salud.peso_kg),
      estatura_cm: estatura,
      fecha_medicion: salud.fecha_medicion || null,
      medicamentos: t(salud.medicamentos),
      enfermedades: t(salud.enfermedades),
      alergias: t(salud.alergias),
    };
    const vacio = Object.values(payload).every((v) => v == null);
    if (vacio) {
      const { error: e } = await supabase.from('colaborador_salud').delete().eq('empleado_id', empleadoId);
      if (e) throw e;
      return;
    }
    const { error: e } = await supabase
      .from('colaborador_salud')
      .upsert({ empleado_id: empleadoId, ...payload }, { onConflict: 'empleado_id' });
    if (e) throw e;
  };

  // ══════════════════════════════════════════════════════════════════
  //  CREAR
  //  data = { ...empleado, ...ficha, hijos: [], salario?: number|'' }
  //  Si la cédula ya existe en ec_empleado (p. ej. viene de Competencias)
  //  y no tiene ficha, se reutiliza ese colaborador.
  // ══════════════════════════════════════════════════════════════════
  const createColaborador = useCallback(async (data, fotoFile = null) => {
    let fotoPath = null;
    try {
      const msg = validar(data);
      if (msg) return { success: false, error: msg };

      const emp = buildEmpleadoPayload(data);

      // ¿Ya existe en la lista única?
      const { data: existente, error: e0 } = await supabase
        .from('ec_empleado')
        .select('id, colaborador_ficha(id)')
        .eq('cedula', emp.cedula)
        .maybeSingle();
      if (e0) throw e0;

      const fichaExistente = existente && (Array.isArray(existente.colaborador_ficha)
        ? existente.colaborador_ficha.length : existente.colaborador_ficha);
      if (fichaExistente) {
        return { success: false, error: 'Ese colaborador ya tiene ficha en Datos Colaboradores.' };
      }

      let empleadoId = existente?.id;
      if (empleadoId) {
        const { error: e1 } = await supabase.from('ec_empleado').update(emp).eq('id', empleadoId);
        if (e1) throw e1;
      } else {
        empleadoId = crypto.randomUUID();
        const { error: e1 } = await supabase.from('ec_empleado').insert({ id: empleadoId, ...emp, is_active: true });
        if (e1) throw e1;
      }

      if (fotoFile) fotoPath = await subirFoto(empleadoId, fotoFile);

      const { data: auth } = await supabase.auth.getUser();
      const { error: e2 } = await supabase.from('colaborador_ficha').insert({
        empleado_id: empleadoId,
        ...buildFichaPayload(data),
        foto_path: fotoPath,
        is_active: true,
        created_by: auth?.user?.id ?? null,
      });
      if (e2) throw e2;

      await syncHijos(empleadoId, data.hijos || [], []);
      await syncSalario(empleadoId, data);
      await syncSalud(empleadoId, data.salud);

      await fetchAll();
      return { success: true, id: empleadoId };
    } catch (e) {
      if (fotoPath) await borrarFoto(fotoPath);
      return { success: false, error: friendlyError(e) };
    }
  }, [fetchAll]);

  // ══════════════════════════════════════════════════════════════════
  //  EDITAR — opts: { fotoFile, quitarFoto }
  // ══════════════════════════════════════════════════════════════════
  const updateColaborador = useCallback(async (colab, data, opts = {}) => {
    let nuevaFoto = null;
    try {
      const msg = validar(data);
      if (msg) return { success: false, error: msg };

      let fotoPath = colab.ficha?.foto_path || null;
      if (opts.fotoFile) {
        nuevaFoto = await subirFoto(colab.id, opts.fotoFile);
        fotoPath = nuevaFoto;
      } else if (opts.quitarFoto) {
        fotoPath = null;
      }

      const { error: e1 } = await supabase
        .from('ec_empleado').update(buildEmpleadoPayload(data)).eq('id', colab.id);
      if (e1) throw e1;

      const { error: e2 } = await supabase
        .from('colaborador_ficha')
        .update({ ...buildFichaPayload(data), foto_path: fotoPath })
        .eq('empleado_id', colab.id);
      if (e2) throw e2;

      await syncHijos(colab.id, data.hijos || [], colab.hijos || []);
      await syncSalario(colab.id, data);
      await syncSalud(colab.id, data.salud);

      if (colab.ficha?.foto_path && colab.ficha.foto_path !== fotoPath) await borrarFoto(colab.ficha.foto_path);

      await fetchAll();
      return { success: true };
    } catch (e) {
      if (nuevaFoto) await borrarFoto(nuevaFoto);
      return { success: false, error: friendlyError(e) };
    }
  }, [fetchAll]);

  // ── Solo cambiar la foto (botón rápido en la tarjeta) ─────────────
  const cambiarFoto = useCallback(async (colab, fotoFile) => {
    let nuevaFoto = null;
    try {
      nuevaFoto = await subirFoto(colab.id, fotoFile);
      const { error: e } = await supabase
        .from('colaborador_ficha').update({ foto_path: nuevaFoto }).eq('empleado_id', colab.id);
      if (e) throw e;
      if (colab.ficha?.foto_path) await borrarFoto(colab.ficha.foto_path);
      await fetchAll();
      return { success: true };
    } catch (e) {
      if (nuevaFoto) await borrarFoto(nuevaFoto);
      return { success: false, error: friendlyError(e) };
    }
  }, [fetchAll]);

  // ══════════════════════════════════════════════════════════════════
  //  RETIRAR / REACTIVAR
  // ══════════════════════════════════════════════════════════════════
  const retirarColaborador = useCallback(async (colab, fechaRetiro = hoyISO()) => {
    try {
      const { error: e1 } = await supabase
        .from('colaborador_ficha')
        .update({ is_active: false, fecha_retiro: fechaRetiro })
        .eq('empleado_id', colab.id);
      if (e1) throw e1;
      // También deja de salir en Evaluación de Competencias (no se borra nada)
      const { error: e2 } = await supabase.from('ec_empleado').update({ is_active: false }).eq('id', colab.id);
      if (e2) throw e2;
      await fetchAll();
      return { success: true };
    } catch (e) {
      return { success: false, error: friendlyError(e) };
    }
  }, [fetchAll]);

  const terminarContrato = useCallback(async (colab, fecha, motivo) => {
    try {
      if (!fecha) return { success: false, error: 'Indica la fecha de terminación.' };
      const { error: e } = await supabase.rpc('colab_terminar_contrato', {
        p_empleado: colab.id, p_fecha: fecha, p_motivo: motivo || null,
      });
      if (e) throw e;
      // Envío inmediato de los correos (si falla, salen en el envío automático de mañana)
      let correoOk = true;
      try {
        const { data, error: ef } = await supabase.functions.invoke('colaboradores-alerts', { body: {} });
        if (ef || data?.ok === false) correoOk = false;
      } catch { correoOk = false; }
      await fetchAll();
      return { success: true, correoOk };
    } catch (e) {
      return { success: false, error: friendlyError(e) };
    }
  }, [fetchAll]);

  const reactivarColaborador = useCallback(async (colab) => {
    try {
      const { error: e } = await supabase
        .from('colaborador_ficha')
        .update({ is_active: true, fecha_retiro: null })
        .eq('empleado_id', colab.id);
      if (e) throw e;
      await fetchAll();
      return { success: true };
    } catch (e) {
      return { success: false, error: friendlyError(e) };
    }
  }, [fetchAll]);

  // ══════════════════════════════════════════════════════════════════
  //  ELIMINAR — borra ficha, hijos, salario y foto.
  //  El registro en ec_empleado (y sus evaluaciones) NO se toca.
  // ══════════════════════════════════════════════════════════════════
  const deleteColaborador = useCallback(async (colab) => {
    try {
      const { error: e1 } = await supabase.from('colaborador_hijo').delete().eq('empleado_id', colab.id);
      if (e1) throw e1;
      // Salario: si no hay permiso, RLS no borra nada (no es error)
      await supabase.from('colaborador_salario').delete().eq('empleado_id', colab.id);
      await supabase.from('colaborador_salud').delete().eq('empleado_id', colab.id);
      await supabase.from('colaborador_examen').delete().eq('empleado_id', colab.id);
      const { error: e2 } = await supabase.from('colaborador_ficha').delete().eq('empleado_id', colab.id);
      if (e2) throw e2;
      await borrarFoto(colab.ficha?.foto_path);
      setColaboradores((prev) => prev.filter((x) => x.id !== colab.id));
      return { success: true };
    } catch (e) {
      return { success: false, error: friendlyError(e) };
    }
  }, []);

  // ══════════════════════════════════════════════════════════════════
  //  EXÁMENES Y SEGUIMIENTO (permiso :salud)
  // ══════════════════════════════════════════════════════════════════
  const buildExamen = (d) => ({
    tipo:            d.tipo,
    fecha:           d.fecha || null,
    resultado:       t(d.resultado),
    recomendaciones: t(d.recomendaciones),
    seguimiento:     t(d.seguimiento),
    proximo_control: d.proximo_control || null,
  });

  const saveExamen = useCallback(async (empleadoId, data, id = null) => {
    try {
      if (!TIPOS_EXAMEN.includes(data.tipo)) return { success: false, error: 'Selecciona el tipo de examen.' };
      if (!data.fecha && !t(data.resultado) && !t(data.recomendaciones)) {
        return { success: false, error: 'Indica al menos la fecha, el resultado o las recomendaciones.' };
      }
      if (id) {
        const { error: e } = await supabase.from('colaborador_examen').update(buildExamen(data)).eq('id', id);
        if (e) throw e;
      } else {
        const { data: auth } = await supabase.auth.getUser();
        const { error: e } = await supabase.from('colaborador_examen')
          .insert({ empleado_id: empleadoId, ...buildExamen(data), created_by: auth?.user?.id ?? null });
        if (e) throw e;
      }
      await fetchAll();
      return { success: true };
    } catch (e) {
      return { success: false, error: friendlyError(e) };
    }
  }, [fetchAll]);

  const deleteExamen = useCallback(async (id) => {
    try {
      const { error: e } = await supabase.from('colaborador_examen').delete().eq('id', id);
      if (e) throw e;
      await fetchAll();
      return { success: true };
    } catch (e) {
      return { success: false, error: friendlyError(e) };
    }
  }, [fetchAll]);

  // ── URLs frescas (p. ej. antes de imprimir/exportar) ──────────────
  const getFotoUrlsFrescas = useCallback(async (lista) => {
    const paths = (lista || []).map((c) => c.ficha?.foto_path).filter(Boolean);
    if (!paths.length) return {};
    const { data, error: e } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 600);
    if (e) return fotoUrls;
    const map = {};
    (data || []).forEach((x) => { if (x.signedUrl) map[x.path] = x.signedUrl; });
    return map;
  }, [fotoUrls]);

  return {
    colaboradores, fotoUrls, loading, error,
    fetchAll,
    createColaborador, updateColaborador, cambiarFoto,
    retirarColaborador, terminarContrato, reactivarColaborador, deleteColaborador,
    saveExamen, deleteExamen,
    getFotoUrlsFrescas,
  };
}
