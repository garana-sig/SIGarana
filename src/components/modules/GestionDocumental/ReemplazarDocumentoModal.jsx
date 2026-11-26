// src/components/modules/GestionDocumental/ReemplazarDocumentoModal.jsx
// ═══════════════════════════════════════════════════════════════════════
// v1 (26-nov-2026) — Reemplazar / cambiar de proceso (trazabilidad en firme)
//
// Crea un documento NUEVO (código nuevo, versión 1, proceso y/o tipo nuevo)
// que "reemplaza a" el actual. Queda pendiente de aprobación.
// Al aprobarlo gerencia, la BD (trigger document_on_publish):
//   · marca el documento anterior como OBSOLETO ("Reemplazado por …")
//   · pasa los formatos vinculados de la app al documento nuevo
//   · deja el registro en la bitácora (document_event)
// Si gerencia lo rechaza, el documento anterior sigue vigente.
// ═══════════════════════════════════════════════════════════════════════
import React, { useState, useEffect } from 'react';
import { X, Loader2, ArrowRight, AlertCircle, Repeat } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { useAuth } from '../../../context/AuthContext';
import { useDocumentActions } from '../../../hooks/useDocumentActions';

const MAX_MB = 10;
const EXT_OK = ['pdf', 'docx', 'doc', 'xlsx', 'xls'];

export default function ReemplazarDocumentoModal({ document: doc, isOpen, onClose, onSuccess }) {
  const { user } = useAuth();
  const { notifyManagers } = useDocumentActions();

  const [types, setTypes]         = useState([]);
  const [procs, setProcs]         = useState([]);
  const [typeId, setTypeId]       = useState('');
  const [processId, setProcessId] = useState('');
  const [code, setCode]           = useState('');
  const [name, setName]           = useState('');
  const [reason, setReason]       = useState('');
  const [file, setFile]           = useState(null);
  const [calcCode, setCalcCode]   = useState(false);
  const [saving, setSaving]       = useState(false);
  const [error, setError]         = useState(null);
  const [pendiente, setPendiente] = useState(null);   // reemplazo ya solicitado

  // Catálogos + reemplazo pendiente
  useEffect(() => {
    if (!isOpen || !doc) return;
    setTypeId(doc.document_type_id || '');
    setProcessId(doc.process_id || '');
    setName(doc.name || '');
    setReason(''); setFile(null); setError(null); setCode('');
    (async () => {
      const [{ data: t }, { data: p }, { data: pend }] = await Promise.all([
        supabase.from('document_type').select('id, code, name').eq('is_active', true).order('display_order'),
        supabase.from('process').select('id, code, name').eq('is_active', true).order('display_order'),
        supabase.from('document').select('id, code, status')
          .eq('replaces_document_id', doc.id).in('status', ['draft', 'pending_approval']).limit(1),
      ]);
      setTypes(t || []); setProcs(p || []);
      setPendiente(pend?.[0] || null);
    })();
  }, [isOpen, doc]);

  // Código sugerido al elegir tipo y proceso (siguiente número, sin reutilizar)
  useEffect(() => {
    const t = types.find(x => x.id === typeId);
    const p = procs.find(x => x.id === processId);
    if (!t || !p) return;
    let vivo = true;
    (async () => {
      setCalcCode(true);
      const { data, error: e } = await supabase.rpc('get_next_document_code', {
        p_document_type: t.code, p_department: p.code,
      });
      if (vivo) { setCode(e ? '' : data); setCalcCode(false); if (e) setError(e.message); }
    })();
    return () => { vivo = false; };
  }, [typeId, processId, types, procs]);

  if (!isOpen || !doc) return null;

  const tipoSel = types.find(x => x.id === typeId);
  const procSel = procs.find(x => x.id === processId);
  const procAct = procs.find(x => x.id === doc.process_id);
  const sinCambio = typeId === doc.document_type_id && processId === doc.process_id;

  const onFile = (e) => {
    const f = e.target.files?.[0];
    if (!f) { setFile(null); return; }
    const ext = f.name.split('.').pop().toLowerCase();
    if (!EXT_OK.includes(ext)) { setError('Solo PDF, Word o Excel'); e.target.value = ''; return; }
    if (f.size > MAX_MB * 1024 * 1024) { setError(`El archivo no debe superar ${MAX_MB} MB`); e.target.value = ''; return; }
    setError(null); setFile(f);
  };

  const guardar = async () => {
    setError(null);
    if (sinCambio) { setError('Elige otro proceso o tipo: el reemplazo es para cambiar de proceso/código.'); return; }
    if (!code) { setError('No se pudo calcular el código nuevo.'); return; }
    if (!name.trim()) { setError('El nombre es obligatorio.'); return; }
    if (!reason.trim()) { setError('El motivo del cambio es obligatorio.'); return; }
    if (!window.confirm(
      `¿Solicitar el reemplazo?\n\n` +
      `${doc.code} v${String(doc.version || 1).padStart(2, '0')}  →  ${code} v01\n` +
      `Proceso: ${procAct?.name || '—'} → ${procSel?.name || '—'}\n\n` +
      `• El documento nuevo queda PENDIENTE de aprobación.\n` +
      `• Al aprobarlo gerencia, ${doc.code} pasa a OBSOLETO y los formatos vinculados de la app se pasan a ${code}.\n` +
      `• Si se rechaza, ${doc.code} sigue vigente.`
    )) return;

    try {
      setSaving(true);
      // 1. Archivo (opcional: si aún no está, se sube después como primer archivo)
      let filePatch = {};
      if (file) {
        const ext = file.name.split('.').pop().toLowerCase();
        const folder = tipoSel?.code || 'general';
        let path = `${folder}/${code}_v1.${ext}`;
        let { error: upErr } = await supabase.storage.from('documents')
          .upload(path, file, { cacheControl: '3600', upsert: false });
        if (upErr && /exist|duplicate/i.test(upErr.message || '')) {
          path = `${folder}/${code}_v1_${Date.now()}.${ext}`;
          ({ error: upErr } = await supabase.storage.from('documents')
            .upload(path, file, { cacheControl: '3600', upsert: false }));
        }
        if (upErr) throw new Error(`Error al subir archivo: ${upErr.message}`);
        filePatch = { file_path: path, file_name: file.name, file_size: file.size, mime_type: file.type || null };
      }

      // 2. Documento nuevo (copia el control de archivo del anterior)
      const ahora = new Date().toISOString();
      const { data: nuevo, error: insErr } = await supabase.from('document').insert({
        code,
        name: name.trim(),
        document_type_id: typeId,
        process_id: processId,
        objective: doc.objective || null,
        scope: doc.scope || null,
        responsible: doc.responsible || null,
        storage_location: doc.storage_location || null,
        file_type_magnetic: doc.file_type_magnetic ?? false,
        file_type_physical: doc.file_type_physical ?? false,
        retention_central: doc.retention_central ?? null,
        retention_management: doc.retention_management ?? null,
        disposition_total_conservation: doc.disposition_total_conservation ?? false,
        disposition_selection: doc.disposition_selection ?? false,
        disposition_elimination: doc.disposition_elimination ?? false,
        version: 1,
        current_version: 1,
        status: 'pending_approval',
        is_new_document: true,
        replaces_document_id: doc.id,
        change_reason: `Reemplaza a ${doc.code} v${String(doc.version || 1).padStart(2, '0')}. ${reason.trim()}`,
        change_date: ahora,
        created_by: user.id,
        ...filePatch,
      }).select().single();
      if (insErr) {
        if (/duplicate|unique/i.test(insErr.message)) throw new Error(`El código ${code} ya existe. Vuelve a abrir el reemplazo.`);
        throw insErr;
      }

      // 3. Bitácora
      await supabase.from('document_event').insert([
        { document_id: doc.id,    event_type: 'reemplazo_solicitado', related_document_id: nuevo.id,
          detail: `Se solicitó reemplazo por ${code} (${procSel?.name || ''}). Motivo: ${reason.trim()}`, created_by: user.id },
      ]);

      // 4. Aviso a gerencia
      try {
        const { data: perfil } = await supabase.from('profile').select('full_name').eq('id', user.id).single();
        await notifyManagers(nuevo, perfil?.full_name || user.email || 'Usuario');
      } catch (e) { console.warn('⚠️ No se notificó a gerencia:', e.message); }

      alert(`✅ Reemplazo enviado para aprobación\n\n${code} v01 quedó pendiente.\n${doc.code} sigue vigente hasta que gerencia lo apruebe.`);
      onSuccess?.();
      onClose();
    } catch (e) {
      console.error('❌ Reemplazo:', e);
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="bg-white rounded-lg shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-b" style={{ borderColor: '#dedecc' }}>
          <div>
            <h2 className="text-xl font-bold flex items-center gap-2" style={{ color: '#2e5244' }}>
              <Repeat className="h-5 w-5" /> Reemplazar / cambiar de proceso
            </h2>
            <p className="text-sm text-gray-600 mt-1">
              {doc.code} · v{String(doc.version || 1).padStart(2, '0')} · {doc.name}
            </p>
          </div>
          <button onClick={onClose} disabled={saving} className="text-gray-400 hover:text-gray-600"><X className="h-6 w-6" /></button>
        </div>

        <div className="p-5 space-y-4">
          {pendiente ? (
            <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 text-sm text-amber-900 flex gap-2">
              <AlertCircle className="h-5 w-5 flex-shrink-0" />
              <p>Este documento ya tiene un reemplazo pendiente de aprobación: <strong>{pendiente.code}</strong>.
                Gerencia debe aprobarlo o rechazarlo antes de solicitar otro.</p>
            </div>
          ) : (
          <>
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs text-blue-900">
            Se crea un documento nuevo en <strong>versión 1</strong> con referencia a este. Cuando gerencia lo apruebe,
            <strong> {doc.code} pasa a obsoleto</strong> (no se borra) y los formatos de la app se pasan al nuevo.
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-gray-700">Proceso nuevo *</label>
              <select value={processId} onChange={e => setProcessId(e.target.value)} disabled={saving}
                className="w-full mt-1 p-2 border rounded text-sm">
                {procs.map(p => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-semibold text-gray-700">Tipo de documento *</label>
              <select value={typeId} onChange={e => setTypeId(e.target.value)} disabled={saving}
                className="w-full mt-1 p-2 border rounded text-sm">
                {types.map(t => <option key={t.id} value={t.id}>{t.code} · {t.name}</option>)}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-center gap-3 py-2 rounded-lg" style={{ backgroundColor: '#f0f7f4' }}>
            <span className="font-mono font-bold text-gray-500 line-through">{doc.code}</span>
            <ArrowRight className="h-4 w-4 text-gray-500" />
            <span className="font-mono font-bold text-lg" style={{ color: '#2e5244' }}>
              {calcCode ? <Loader2 className="h-4 w-4 animate-spin inline" /> : (sinCambio ? '—' : code || '—')}
            </span>
            <span className="text-xs text-gray-500">v01</span>
          </div>
          {sinCambio && <p className="text-xs text-amber-700 text-center">Elige el proceso (o tipo) al que pasa el documento.</p>}

          <div>
            <label className="text-xs font-semibold text-gray-700">Nombre *</label>
            <input value={name} onChange={e => setName(e.target.value)} disabled={saving}
              className="w-full mt-1 p-2 border rounded text-sm" />
          </div>

          <div>
            <label className="text-xs font-semibold text-gray-700">Motivo del cambio *</label>
            <textarea value={reason} onChange={e => setReason(e.target.value)} disabled={saving} rows={2}
              placeholder="Ej: Reestructuración de procesos: Gestión Humana se integra a GS"
              className="w-full mt-1 p-2 border rounded text-sm resize-none" />
          </div>

          <div>
            <label className="text-xs font-semibold text-gray-700">Archivo con el código nuevo <span className="font-normal text-gray-500">(opcional)</span></label>
            <input type="file" accept=".pdf,.docx,.xlsx,.doc,.xls" onChange={onFile} disabled={saving}
              className="block w-full mt-1 text-sm text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded file:border-0 file:bg-green-50 file:text-green-700" />
            <p className="text-[11px] text-gray-500 mt-1">Si aún no lo tienes, puedes subirlo después con Editar (cuenta como primer archivo).</p>
          </div>
          </>
          )}

          {error && (
            <div className="bg-red-50 border border-red-200 rounded p-3 text-sm text-red-700">{error}</div>
          )}
        </div>

        <div className="flex justify-end gap-2 p-5 border-t" style={{ borderColor: '#dedecc' }}>
          <button onClick={onClose} disabled={saving} className="px-4 py-2 rounded border text-sm">Cancelar</button>
          {!pendiente && (
            <button onClick={guardar} disabled={saving || sinCambio || calcCode}
              className="px-4 py-2 rounded text-sm text-white font-medium flex items-center gap-2 disabled:opacity-50"
              style={{ backgroundColor: '#2e5244' }}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Solicitar reemplazo
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
