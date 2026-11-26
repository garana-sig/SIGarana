// src/components/modules/SSTBienestar/Colaboradores/DatosColaboradoresTab.jsx
// ═══════════════════════════════════════════════════════════════════
// SST y Bienestar → "Datos Colaboradores"
//   Portada  → indicadores + filtros + tarjetas con foto
//   Detalle  → ficha completa por pestañas (Personal · Laboral · Seg. social y SST · Hijos · Salud y exámenes)
//   Form     → crear / editar (incluye hijos y salario si hay permiso)
//
// Permisos (sst_bienestar:colaboradores:*):
//   access  → ver la pestaña (admin y gerencia siempre)
//   create / edit / delete → admin o asignado
//   salario → ver: admin, gerencia o asignado · editar: admin o asignado
//   salud   → igual que salario (peso, estatura, medicamentos, enfermedades, alergias, exámenes)
//   export  → Excel RE-GH-04 (formato_vinculado 'base_datos_empleados')
//   terminar → botón "Terminar contrato" (avisa a SST y contabilidad por correo)
// Datos: hook useColaboradores (lista única ec_empleado + colaborador_*).
// ═══════════════════════════════════════════════════════════════════

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/app/components/ui/dialog';
import {
  Users, Search, Plus, Pencil, Trash2, Camera, Loader2, AlertTriangle, CheckCircle2, X,
  Cake, Baby, Briefcase, Phone, Mail, MapPin, HeartPulse, Shirt, UserX, UserCheck,
  CalendarClock, FileText, ShieldCheck, User, FileSpreadsheet, Landmark, Stethoscope,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useFormato, etiquetaFormato } from '@/hooks/useFormatoVinculado';
import { exportColaboradores } from '@/utils/exportColaboradores';
import {
  useColaboradores, DEPARTAMENTOS, TIPOS_CONTRATO, ESTADOS_CIVILES, TIPOS_SANGRE,
  NIVELES_EDUCATIVOS, PARENTESCOS, DIAS_AVISO_CONTRATO, TIPOS_EXAMEN, calcularIMC, MOTIVOS_RETIRO,
  fmtFecha, hoyISO, calcularEdad, edadHijo, antiguedad, diasHasta, cumpleEsteMes,
  estadoContrato, iniciales, parseLocalDate,
} from '@/hooks/useColaboradores';

// ── Paleta Garana ────────────────────────────────────────────────────
const C = {
  green: '#2e5244', mint: '#6dbd96', olive: '#6f7b2c', sand: '#dedecc',
  dark: '#1a2e25', amber: '#d97706', cream: '#faf9f5',
  text2: '#56625c', text3: '#8a958f', border: '#e3e6df',
};

const P = 'sst_bienestar:colaboradores';
const fmtCOP = (n) => (n == null ? '—' : n.toLocaleString('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }));

// ── Piezas pequeñas ──────────────────────────────────────────────────
function Btn({ children, onClick, variant = 'primary', disabled, title, type = 'button', small }) {
  const st = {
    primary: { bg: C.green, fg: 'white', bd: C.green },
    light:   { bg: 'white', fg: C.dark,  bd: C.border },
    danger:  { bg: 'white', fg: '#b02020', bd: '#f0c9c9' },
    amber:   { bg: 'white', fg: '#854f0b', bd: '#f3c98b' },
  }[variant];
  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title}
      className="inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-opacity"
      style={{
        background: st.bg, color: st.fg, border: `1px solid ${st.bd}`,
        padding: small ? '5px 10px' : '8px 14px', fontSize: small ? 12 : 13,
        opacity: disabled ? 0.5 : 1, cursor: disabled ? 'not-allowed' : 'pointer',
      }}>
      {children}
    </button>
  );
}

function Tag({ children, color = C.green, bg }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 600,
      color, background: bg || `${color}14`, border: `1px solid ${color}30`,
      borderRadius: 999, padding: '2px 8px', whiteSpace: 'nowrap',
    }}>{children}</span>
  );
}

function Avatar({ url, nombre, size = 76, retirado }) {
  return (
    <div style={{
      width: size, height: size, borderRadius: '50%', flexShrink: 0, overflow: 'hidden',
      background: `linear-gradient(135deg, ${C.mint} 0%, ${C.green} 100%)`,
      border: '3px solid white', boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      filter: retirado ? 'grayscale(1)' : 'none',
    }}>
      {url
        ? <img src={url} alt={nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        : <span style={{ color: 'white', fontWeight: 800, fontSize: size * 0.34, fontFamily: 'Georgia, serif' }}>{iniciales(nombre)}</span>}
    </div>
  );
}

function KV({ k, v, icon: Icon }) {
  return (
    <div style={{ display: 'flex', gap: 10, padding: '7px 0', borderBottom: `1px dashed ${C.border}` }}>
      <span style={{ fontSize: 12, color: C.text3, minWidth: 150, display: 'flex', alignItems: 'center', gap: 6 }}>
        {Icon && <Icon size={13} />}{k}
      </span>
      <span style={{ fontSize: 13, color: C.dark, fontWeight: 500, wordBreak: 'break-word' }}>{v ?? '—'}</span>
    </div>
  );
}

function Stat({ icon: Icon, label, value, color, active, onClick }) {
  return (
    <button type="button" onClick={onClick} style={{
      background: active ? color : 'white', border: `1px solid ${active ? color : C.border}`,
      borderRadius: 12, padding: '12px 14px', textAlign: 'left', cursor: onClick ? 'pointer' : 'default',
      display: 'flex', alignItems: 'center', gap: 12, transition: 'all .15s',
    }}>
      <div style={{
        width: 38, height: 38, borderRadius: 10, background: active ? 'rgba(255,255,255,.2)' : `${color}15`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <Icon size={18} color={active ? 'white' : color} />
      </div>
      <div>
        <p style={{ fontSize: 20, fontWeight: 800, color: active ? 'white' : C.dark, lineHeight: 1 }}>{value}</p>
        <p style={{ fontSize: 11.5, color: active ? 'rgba(255,255,255,.85)' : C.text2, marginTop: 3 }}>{label}</p>
      </div>
    </button>
  );
}

const inputSt = {
  width: '100%', border: `1px solid ${C.border}`, borderRadius: 8, padding: '7px 10px',
  fontSize: 13, color: C.dark, background: 'white', outline: 'none',
};

function Field({ label, children, req, span = 1 }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, gridColumn: `span ${span}` }}>
      <span style={{ fontSize: 12, color: C.text2, fontWeight: 600 }}>{label}{req && <span style={{ color: '#b02020' }}> *</span>}</span>
      {children}
    </label>
  );
}

function Sel({ value, onChange, options, placeholder = 'Seleccionar…' }) {
  return (
    <select value={value || ''} onChange={(e) => onChange(e.target.value)} style={inputSt}>
      <option value="">{placeholder}</option>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
}

function SectionTitle({ icon: Icon, children }) {
  return (
    <p style={{
      fontSize: 12, fontWeight: 700, color: C.green, textTransform: 'uppercase', letterSpacing: .8,
      display: 'flex', alignItems: 'center', gap: 6, margin: '16px 0 8px',
    }}>
      <Icon size={14} />{children}
    </p>
  );
}

// ── Formulario vacío ────────────────────────────────────────────────
const FORM_VACIO = {
  nombre_completo: '', cedula: '', cargo: '', departamento: 'Operativo', fecha_ingreso: '',
  codigo: '', rut: '', fecha_nacimiento: '', estado_civil: '', tipo_sangre: '', nivel_educativo: '',
  celular: '', email: '', direccion: '', municipio: '',
  contacto_emergencia_nombre: '', contacto_emergencia_parentesco: '', contacto_emergencia_telefono: '',
  tipo_contrato: '', numero_contrato: '', fecha_inicio_contrato: '', fecha_fin_contrato: '', ubicacion: '',
  eps: '', afp: '', arl: '', fondo_cesantias: '', caja_compensacion: '', fecha_afiliacion_arl: '',
  fecha_examen_ingreso: '', fecha_proximo_examen: '',
  talla_camisa: '', talla_pantalon: '', talla_calzado: '', observaciones: '',
  hijos: [], salario: '', banco: '', numero_cuenta: '',
  salud: { peso_kg: '', estatura_cm: '', fecha_medicion: '', medicamentos: '', enfermedades: '', alergias: '' },
};
const EXAMEN_VACIO = { tipo: '', fecha: '', resultado: '', recomendaciones: '', seguimiento: '', proximo_control: '' };

function formDesde(c) {
  if (!c) return { ...FORM_VACIO, hijos: [], salud: { ...FORM_VACIO.salud } };
  const f = c.ficha || {};
  const out = { ...FORM_VACIO };
  Object.keys(FORM_VACIO).forEach((k) => {
    if (k in c && c[k] != null) out[k] = c[k];
    if (k in f && f[k] != null) out[k] = f[k];
  });
  out.nombre_completo = c.nombre_completo || '';
  out.cedula = c.cedula || '';
  out.hijos = (c.hijos || []).map((h) => ({ ...h, edad_registrada: h.edad_registrada ?? '' }));
  out.salario = c.pago?.salario ?? '';
  out.banco = c.pago?.banco ?? '';
  out.numero_cuenta = c.pago?.numero_cuenta ?? '';
  out.salud = Object.fromEntries(Object.keys(FORM_VACIO.salud).map((k) => [k, c.salud?.[k] ?? '']));
  return out;
}

// ═══════════════════════════════════════════════════════════════════
export default function DatosColaboradoresTab() {
  const { isGerencia, hasPermission } = useAuth();
  const can = {
    access:     isGerencia || hasPermission(`${P}:access`),
    create:     hasPermission(`${P}:create`),
    edit:       hasPermission(`${P}:edit`),
    delete:     hasPermission(`${P}:delete`),
    salarioVer: isGerencia || hasPermission(`${P}:salario`),
    salarioEdit: hasPermission(`${P}:salario`),
    export:     hasPermission(`${P}:export`),
    saludVer:   isGerencia || hasPermission(`${P}:salud`),
    saludEdit:  hasPermission(`${P}:salud`),
    terminar:   hasPermission(`${P}:terminar`) || hasPermission(`${P}:edit`),
  };
  const { formato } = useFormato('base_datos_empleados');
  const [exportando, setExportando] = useState(false);

  const {
    colaboradores, fotoUrls, loading, error, fetchAll,
    createColaborador, updateColaborador, cambiarFoto,
    retirarColaborador, terminarContrato, reactivarColaborador, deleteColaborador,
    saveExamen, deleteExamen,
  } = useColaboradores();

  // Filtros
  const [q, setQ] = useState('');
  const [fDepto, setFDepto] = useState('');
  const [fContrato, setFContrato] = useState('');
  const [fEstado, setFEstado] = useState('activos'); // activos | retirados | todos
  const [fRapido, setFRapido] = useState(null);       // null | 'cumple' | 'contrato'

  // UI
  const [detalle, setDetalle] = useState(null);       // id
  const [tabDet, setTabDet] = useState('personal');
  const [form, setForm] = useState(null);             // { colab|null, data }
  const [fotoNueva, setFotoNueva] = useState(null);   // File
  const [quitarFoto, setQuitarFoto] = useState(false);
  const [confirm, setConfirm] = useState(null);       // { tipo:'retirar'|'terminar'|'eliminar'|'examen', colab, fecha, motivo, detalle, examen }
  const [exModal, setExModal] = useState(null);       // { colab, id|null, data }
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);
  const fotoRef = useRef(null);
  const fotoRapidaRef = useRef(null);

  // Vista previa de la foto elegida en el formulario (se libera al cambiar)
  const previewNueva = useMemo(() => (fotoNueva ? URL.createObjectURL(fotoNueva) : null), [fotoNueva]);
  useEffect(() => () => { if (previewNueva) URL.revokeObjectURL(previewNueva); }, [previewNueva]);

  useEffect(() => { if (can.access) fetchAll(); }, [can.access, fetchAll]);
  useEffect(() => { if (msg?.type === 'ok') { const t = setTimeout(() => setMsg(null), 3500); return () => clearTimeout(t); } }, [msg]);

  const colabDetalle = useMemo(() => colaboradores.find((c) => c.id === detalle) || null, [colaboradores, detalle]);

  // ── Indicadores ────────────────────────────────────────────────────
  const activos = useMemo(() => colaboradores.filter((c) => c.ficha?.is_active !== false), [colaboradores]);
  const stats = useMemo(() => ({
    activos:  activos.length,
    cumple:   activos.filter((c) => cumpleEsteMes(c.ficha?.fecha_nacimiento)).length,
    contrato: activos.filter((c) => estadoContrato(c.ficha)).length,
    hijos:    activos.reduce((s, c) => s + (c.hijos?.length || 0), 0),
  }), [activos]);

  // ── Filtrado ───────────────────────────────────────────────────────
  const lista = useMemo(() => {
    const term = q.trim().toLowerCase();
    return colaboradores.filter((c) => {
      const act = c.ficha?.is_active !== false;
      if (fEstado === 'activos' && !act) return false;
      if (fEstado === 'retirados' && act) return false;
      if (fDepto && c.departamento !== fDepto) return false;
      if (fContrato && c.ficha?.tipo_contrato !== fContrato) return false;
      if (fRapido === 'cumple' && !cumpleEsteMes(c.ficha?.fecha_nacimiento)) return false;
      if (fRapido === 'contrato' && !estadoContrato(c.ficha)) return false;
      if (term) {
        const txt = `${c.nombre_completo} ${c.cedula} ${c.cargo || ''} ${c.ficha?.codigo || ''}`.toLowerCase();
        if (!txt.includes(term)) return false;
      }
      return true;
    }).sort((a, b) => {
      if (fRapido === 'cumple') {
        return (parseLocalDate(a.ficha?.fecha_nacimiento)?.getDate() ?? 99) - (parseLocalDate(b.ficha?.fecha_nacimiento)?.getDate() ?? 99);
      }
      if (fRapido === 'contrato') return (diasHasta(a.ficha?.fecha_fin_contrato) ?? 9999) - (diasHasta(b.ficha?.fecha_fin_contrato) ?? 9999);
      return a.nombre_completo.localeCompare(b.nombre_completo, 'es');
    });
  }, [colaboradores, q, fDepto, fContrato, fEstado, fRapido]);

  // ── Acciones ───────────────────────────────────────────────────────
  const abrirForm = (colab = null) => {
    setForm({ colab, data: formDesde(colab) });
    setFotoNueva(null);
    setQuitarFoto(false);
  };
  const setF = (k, v) => setForm((f) => ({ ...f, data: { ...f.data, [k]: v } }));
  const setHijo = (i, k, v) => setForm((f) => {
    const hijos = f.data.hijos.slice();
    hijos[i] = { ...hijos[i], [k]: v };
    return { ...f, data: { ...f.data, hijos } };
  });
  const addHijo = () => setForm((f) => ({ ...f, data: { ...f.data, hijos: [...f.data.hijos, { nombre: '', fecha_nacimiento: '', edad_registrada: '' }] } }));
  const setSalud = (k, v) => setForm((f) => ({ ...f, data: { ...f.data, salud: { ...f.data.salud, [k]: v } } }));
  const delHijo = (i) => setForm((f) => ({ ...f, data: { ...f.data, hijos: f.data.hijos.filter((_, j) => j !== i) } }));

  const guardar = async (e) => {
    e?.preventDefault?.();
    setSaving(true);
    const data = { ...form.data };
    if (!can.salarioEdit) { delete data.salario; delete data.banco; delete data.numero_cuenta; } // undefined → el hook no los toca
    if (!can.saludEdit) delete data.salud;
    const r = form.colab
      ? await updateColaborador(form.colab, data, { fotoFile: fotoNueva, quitarFoto })
      : await createColaborador(data, fotoNueva);
    setSaving(false);
    if (r.success) {
      setMsg({ type: 'ok', text: form.colab ? 'Colaborador actualizado.' : 'Colaborador creado.' });
      setForm(null);
    } else {
      setMsg({ type: 'error', text: r.error, enForm: true });
    }
  };

  const onFotoRapida = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !colabDetalle) return;
    setSaving(true);
    const r = await cambiarFoto(colabDetalle, file);
    setSaving(false);
    setMsg(r.success ? { type: 'ok', text: 'Foto actualizada.' } : { type: 'error', text: r.error });
  };

  const ejecutarConfirm = async () => {
    if (!confirm) return;
    setSaving(true);
    let r;
    if (confirm.tipo === 'retirar') r = await retirarColaborador(confirm.colab, confirm.fecha || hoyISO());
    if (confirm.tipo === 'terminar') r = await terminarContrato(confirm.colab, confirm.fecha, [confirm.motivo, confirm.detalle].filter(Boolean).join(' — '));
    if (confirm.tipo === 'eliminar') r = await deleteColaborador(confirm.colab);
    if (confirm.tipo === 'examen') r = await deleteExamen(confirm.examen.id);
    setSaving(false);
    if (r?.success) {
      setMsg({ type: 'ok', text:
        confirm.tipo === 'terminar'
          ? (r.correoOk
              ? 'Contrato terminado. Se envió correo a SST (examen de egreso) y a contabilidad (liquidación).'
              : 'Contrato terminado. El correo no salió ahora; se enviará en el envío automático de mañana.')
          : confirm.tipo === 'retirar' ? 'Colaborador marcado como retirado.'
          : confirm.tipo === 'examen' ? 'Examen eliminado.' : 'Ficha eliminada.' });
      if (confirm.tipo === 'eliminar') setDetalle(null);
      setConfirm(null);
    } else {
      setMsg({ type: 'error', text: r?.error || 'No se pudo completar la acción.' });
      setConfirm(null);
    }
  };

  const reactivar = async (colab) => {
    setSaving(true);
    const r = await reactivarColaborador(colab);
    setSaving(false);
    setMsg(r.success ? { type: 'ok', text: 'Colaborador reactivado.' } : { type: 'error', text: r.error });
  };

  const guardarExamen = async (e) => {
    e?.preventDefault?.();
    setSaving(true);
    const r = await saveExamen(exModal.colab.id, exModal.data, exModal.id);
    setSaving(false);
    if (r.success) { setMsg({ type: 'ok', text: exModal.id ? 'Examen actualizado.' : 'Examen registrado.' }); setExModal(null); }
    else setMsg({ type: 'error', text: r.error, enExamen: true });
  };
  const setEx = (k, v) => setExModal((m) => ({ ...m, data: { ...m.data, [k]: v } }));

  const descargarExcel = async () => {
    setExportando(true);
    try {
      await exportColaboradores(lista, formato);
      setMsg({ type: 'ok', text: `Excel ${formato?.code || ''} generado (${lista.length} colaboradores).` });
    } catch (e) {
      setMsg({ type: 'error', text: e.message || 'No se pudo generar el Excel.' });
    } finally {
      setExportando(false);
    }
  };

  // ── Sin acceso ─────────────────────────────────────────────────────
  if (!can.access) {
    return (
      <div style={{ background: 'white', borderRadius: 14, padding: '48px 24px', textAlign: 'center', color: C.text2 }}>
        <ShieldCheck size={40} style={{ opacity: .3, margin: '0 auto 10px' }} />
        <p style={{ fontWeight: 700 }}>No tienes acceso a Datos Colaboradores</p>
        <p style={{ fontSize: 13, color: C.text3, marginTop: 4 }}>Solicita el permiso al administrador.</p>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════
  //  TARJETA
  // ══════════════════════════════════════════════════════════════════
  const Tarjeta = ({ c }) => {
    const f = c.ficha || {};
    const ret = f.is_active === false;
    const ec = estadoContrato(f);
    const dias = diasHasta(f.fecha_fin_contrato);
    const cumple = cumpleEsteMes(f.fecha_nacimiento);
    const edad = calcularEdad(f.fecha_nacimiento);
    const ant = antiguedad(f.fecha_inicio_contrato || c.fecha_ingreso);
    return (
      <button type="button" onClick={() => { setDetalle(c.id); setTabDet('personal'); }}
        style={{
          background: 'white', border: `1px solid ${ec && !ret ? '#f3c98b' : C.border}`, borderRadius: 16,
          overflow: 'hidden', textAlign: 'left', cursor: 'pointer', position: 'relative',
          boxShadow: '0 1px 4px rgba(0,0,0,0.05)', transition: 'transform .15s, box-shadow .15s',
          opacity: ret ? .72 : 1, display: 'flex', flexDirection: 'column',
        }}
        onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 8px 20px rgba(46,82,68,.12)'; }}
        onMouseLeave={(e) => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = '0 1px 4px rgba(0,0,0,0.05)'; }}>
        {/* Banda superior */}
        <div style={{
          height: 54, background: ret ? '#d1d5db' : `linear-gradient(135deg, ${C.green} 0%, ${C.mint} 100%)`,
          position: 'relative',
        }}>
          {cumple && !ret && (
            <span title="Cumple años este mes" style={{
              position: 'absolute', top: 8, right: 8, background: 'white', borderRadius: 999,
              padding: '3px 8px', fontSize: 11, fontWeight: 700, color: '#be185d', display: 'flex', alignItems: 'center', gap: 4,
            }}><Cake size={12} />{parseLocalDate(f.fecha_nacimiento)?.getDate()}</span>
          )}
          {ret && <span style={{ position: 'absolute', top: 8, right: 8 }}><Tag color="#4b5563" bg="white">Retirado</Tag></span>}
        </div>
        {/* position+zIndex: la banda es 'relative' y sin esto queda encima de la foto */}
        <div style={{ marginTop: -38, display: 'flex', justifyContent: 'center', position: 'relative', zIndex: 1 }}>
          <Avatar url={fotoUrls[f.foto_path]} nombre={c.nombre_completo} retirado={ret} />
        </div>
        <div style={{ padding: '8px 14px 14px', textAlign: 'center', flex: 1, display: 'flex', flexDirection: 'column' }}>
          <p style={{ fontSize: 13.5, fontWeight: 800, color: C.dark, lineHeight: 1.25, fontFamily: 'Georgia, serif' }}>
            {c.nombre_completo}
          </p>
          <p style={{ fontSize: 12, color: C.text2, marginTop: 3, minHeight: 16 }}>{c.cargo || 'Sin cargo'}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, justifyContent: 'center', marginTop: 8 }}>
            <Tag color={c.departamento === 'Administrativo' ? C.olive : C.green}>{c.departamento}</Tag>
            {f.tipo_contrato && <Tag color="#1d4ed8">{f.tipo_contrato}</Tag>}
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 14, marginTop: 10, fontSize: 11.5, color: C.text2 }}>
            {edad != null && <span title="Edad">{edad} años</span>}
            {ant && <span title="Antigüedad">⏱ {ant}</span>}
            <span title="Hijos" style={{ display: 'flex', alignItems: 'center', gap: 3 }}><Baby size={12} />{c.hijos?.length || 0}</span>
          </div>
          {ec && !ret && (
            <div style={{
              marginTop: 10, background: '#fef3e2', color: '#854f0b', borderRadius: 8,
              fontSize: 11.5, fontWeight: 600, padding: '5px 8px', display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'center',
            }}>
              <CalendarClock size={13} />
              {ec === 'vencido' ? `Contrato vencido (${fmtFecha(f.fecha_fin_contrato)})`
                : dias === 0 ? 'Contrato vence hoy' : `Contrato vence en ${dias} día${dias === 1 ? '' : 's'}`}
            </div>
          )}
        </div>
      </button>
    );
  };

  // ══════════════════════════════════════════════════════════════════
  //  DETALLE
  // ══════════════════════════════════════════════════════════════════
  const Detalle = () => {
    const c = colabDetalle;
    if (!c) return null;
    const f = c.ficha || {};
    const ret = f.is_active === false;
    const TABS_DET = [
      { id: 'personal', label: 'Personal', icon: User },
      { id: 'laboral',  label: 'Laboral',  icon: Briefcase },
      { id: 'social',   label: 'Seg. social y SST', icon: HeartPulse },
      { id: 'familia',  label: `Hijos (${c.hijos?.length || 0})`, icon: Baby },
      ...(can.saludVer ? [{ id: 'salud', label: 'Salud y exámenes', icon: Stethoscope }] : []),
    ];
    return (
      <div className="grid gap-5 md:grid-cols-[220px_minmax(0,1fr)]">
        {/* Columna izquierda */}
        <div style={{ textAlign: 'center' }}>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <Avatar url={fotoUrls[f.foto_path]} nombre={c.nombre_completo} size={150} retirado={ret} />
          </div>
          <p style={{ fontSize: 15, fontWeight: 800, color: C.dark, marginTop: 10, fontFamily: 'Georgia, serif' }}>{c.nombre_completo}</p>
          <p style={{ fontSize: 12.5, color: C.text2 }}>C.C. {Number(c.cedula).toLocaleString('es-CO')}</p>
          {f.codigo && <p style={{ fontSize: 12, color: C.text3 }}>{f.codigo}</p>}
          <div style={{ display: 'flex', gap: 4, justifyContent: 'center', flexWrap: 'wrap', marginTop: 8 }}>
            {ret ? <Tag color="#4b5563">Retirado {f.fecha_retiro ? `· ${fmtFecha(f.fecha_retiro)}` : ''}{f.motivo_retiro ? ` · ${f.motivo_retiro}` : ''}</Tag> : <Tag color={C.green}>Activo</Tag>}
            {!c.is_active && !ret && <Tag color={C.text3}>No evaluado en Competencias</Tag>}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 14 }}>
            {can.edit && (
              <>
                <Btn variant="light" onClick={() => fotoRapidaRef.current?.click()} disabled={saving}>
                  {saving ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}Cambiar foto
                </Btn>
                <input ref={fotoRapidaRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onFotoRapida} />
                <Btn variant="light" onClick={() => abrirForm(c)}><Pencil size={14} />Editar datos</Btn>
                {ret
                  ? <Btn variant="light" onClick={() => reactivar(c)} disabled={saving}><UserCheck size={14} />Reactivar</Btn>
                  : <Btn variant="light" onClick={() => setConfirm({ tipo: 'retirar', colab: c, fecha: hoyISO() })}><UserX size={14} />Marcar como retirado</Btn>}
              </>
            )}
            {can.terminar && !ret && (
              <Btn variant="amber" onClick={() => setConfirm({ tipo: 'terminar', colab: c, fecha: hoyISO(), motivo: '', detalle: '' })}>
                <UserX size={14} />Terminar contrato
              </Btn>
            )}
            {can.delete && (
              <Btn variant="danger" onClick={() => setConfirm({ tipo: 'eliminar', colab: c })}><Trash2 size={14} />Eliminar ficha</Btn>
            )}
          </div>
        </div>

        {/* Columna derecha */}
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', background: C.cream, borderRadius: 10, padding: 4, marginBottom: 12 }}>
            {TABS_DET.map((t) => {
              const I = t.icon; const on = tabDet === t.id;
              return (
                <button key={t.id} type="button" onClick={() => setTabDet(t.id)} style={{
                  display: 'flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, border: 'none',
                  background: on ? C.green : 'transparent', color: on ? 'white' : C.text2, fontSize: 12.5, fontWeight: on ? 700 : 500, cursor: 'pointer',
                }}><I size={13} />{t.label}</button>
              );
            })}
          </div>

          {tabDet === 'personal' && (
            <div>
              <KV k="RUT" v={f.rut} />
              <KV k="Fecha de nacimiento" v={f.fecha_nacimiento ? `${fmtFecha(f.fecha_nacimiento)} (${calcularEdad(f.fecha_nacimiento)} años)` : null} icon={Cake} />
              <KV k="Estado civil" v={f.estado_civil} />
              <KV k="Tipo de sangre" v={f.tipo_sangre} />
              <KV k="Nivel educativo" v={f.nivel_educativo} />
              <KV k="Celular" v={f.celular} icon={Phone} />
              <KV k="Correo" v={f.email} icon={Mail} />
              <KV k="Dirección" v={[f.direccion, f.municipio].filter(Boolean).join(' · ') || null} icon={MapPin} />
              <KV k="Contacto de emergencia" v={f.contacto_emergencia_nombre
                ? `${f.contacto_emergencia_nombre}${f.contacto_emergencia_parentesco ? ` (${f.contacto_emergencia_parentesco})` : ''}${f.contacto_emergencia_telefono ? ` · ${f.contacto_emergencia_telefono}` : ''}`
                : null} />
            </div>
          )}

          {tabDet === 'laboral' && (
            <div>
              <KV k="Cargo" v={c.cargo} />
              <KV k="Departamento" v={c.departamento} />
              <KV k="Tipo de contrato" v={f.tipo_contrato} />
              <KV k="N.° de contrato" v={f.numero_contrato} />
              <KV k="Inicio de contrato" v={fmtFecha(f.fecha_inicio_contrato)} />
              <KV k="Fin de contrato" v={f.fecha_fin_contrato ? fmtFecha(f.fecha_fin_contrato) : (f.tipo_contrato ? 'Sin fecha de fin' : null)} />
              <KV k="Antigüedad" v={antiguedad(f.fecha_inicio_contrato || c.fecha_ingreso)} />
              <KV k="Ubicación" v={f.ubicacion} />
              {can.salarioVer && <KV k="Salario" v={fmtCOP(c.salario)} />}
              {can.salarioVer && <KV k="Banco · cuenta" icon={Landmark} v={[c.pago?.banco, c.pago?.numero_cuenta].filter(Boolean).join(' · ') || null} />}
              <KV k="Tallas de dotación" icon={Shirt} v={[
                f.talla_camisa && `Camisa ${f.talla_camisa}`, f.talla_pantalon && `Pantalón ${f.talla_pantalon}`, f.talla_calzado && `Calzado ${f.talla_calzado}`,
              ].filter(Boolean).join(' · ') || null} />
              <KV k="Observaciones" v={f.observaciones} icon={FileText} />
            </div>
          )}

          {tabDet === 'social' && (
            <div>
              <KV k="EPS" v={f.eps} />
              <KV k="Fondo de pensiones" v={f.afp} />
              <KV k="Cesantías" v={f.fondo_cesantias} />
              <KV k="ARL" v={f.arl} />
              <KV k="Afiliación ARL" v={fmtFecha(f.fecha_afiliacion_arl)} />
              <KV k="Caja de compensación" v={f.caja_compensacion} />
              <KV k="Examen de ingreso" v={fmtFecha(f.fecha_examen_ingreso)} />
              <KV k="Próximo examen periódico" v={f.fecha_proximo_examen ? (() => {
                const d = diasHasta(f.fecha_proximo_examen);
                return <span>{fmtFecha(f.fecha_proximo_examen)} {d < 0 && <Tag color={C.amber}>Vencido</Tag>}{d >= 0 && d <= DIAS_AVISO_CONTRATO && <Tag color={C.amber}>Próximo</Tag>}</span>;
              })() : null} />
            </div>
          )}

          {tabDet === 'familia' && (
            c.hijos?.length ? (
              <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))' }}>
                {c.hijos.map((h) => {
                  const ed = edadHijo(h);
                  return (
                    <div key={h.id} style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: '10px 12px', display: 'flex', gap: 10, alignItems: 'center' }}>
                      <div style={{ width: 34, height: 34, borderRadius: '50%', background: `${C.mint}25`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <Baby size={16} color={C.green} />
                      </div>
                      <div>
                        <p style={{ fontSize: 13, fontWeight: 700, color: C.dark }}>{h.nombre}</p>
                        <p style={{ fontSize: 11.5, color: C.text2 }}>
                          {ed != null ? `${ed} año${ed === 1 ? '' : 's'}` : 'Edad sin dato'}
                          {h.fecha_nacimiento ? ` · ${fmtFecha(h.fecha_nacimiento)}` : ' · sin fecha'}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : <p style={{ fontSize: 13, color: C.text3, padding: '20px 0' }}>No tiene hijos registrados.</p>
          )}

          {tabDet === 'salud' && can.saludVer && (() => {
            const sa = c.salud || {};
            const imc = calcularIMC(sa.peso_kg, sa.estatura_cm);
            const exs = c.examenes || [];
            return (
              <div>
                <KV k="Peso" v={sa.peso_kg != null ? `${sa.peso_kg} kg${sa.fecha_medicion ? ` (${fmtFecha(sa.fecha_medicion)})` : ''}` : null} />
                <KV k="Estatura" v={sa.estatura_cm != null ? `${sa.estatura_cm} cm` : null} />
                <KV k="IMC" v={imc ? <span>{imc.valor} {' '}
                  <Tag color={imc.categoria === 'Normal' ? C.green : C.amber}>{imc.categoria}</Tag></span> : null} />
                <KV k="Medicamentos" v={sa.medicamentos} />
                <KV k="Enfermedad diagnosticada" v={sa.enfermedades} />
                <KV k="Alergias" v={sa.alergias} />

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '18px 0 8px' }}>
                  <p style={{ fontSize: 12, fontWeight: 700, color: C.green, textTransform: 'uppercase', letterSpacing: .8, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Stethoscope size={14} />Exámenes y seguimiento ({exs.length})
                  </p>
                  {can.saludEdit && (
                    <Btn variant="light" small onClick={() => setExModal({ colab: c, id: null, data: { ...EXAMEN_VACIO } })}>
                      <Plus size={13} />Agregar examen
                    </Btn>
                  )}
                </div>
                {exs.length === 0 ? (
                  <p style={{ fontSize: 13, color: C.text3, padding: '10px 0' }}>Sin exámenes registrados.</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {exs.map((x) => {
                      const dp = diasHasta(x.proximo_control);
                      return (
                        <div key={x.id} style={{ border: `1px solid ${C.border}`, borderRadius: 10, padding: '10px 12px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <Tag color={x.tipo === 'Ingreso' ? C.green : x.tipo === 'Periódico' ? '#1d4ed8' : x.tipo === 'Retiro' ? '#4b5563' : C.olive}>{x.tipo}</Tag>
                            <span style={{ fontSize: 12.5, fontWeight: 700, color: C.dark }}>{x.fecha ? fmtFecha(x.fecha) : 'Sin fecha'}</span>
                            {x.proximo_control && (
                              <Tag color={dp != null && dp <= DIAS_AVISO_CONTRATO ? C.amber : C.text2}>
                                Próx. control {fmtFecha(x.proximo_control)}{dp != null && dp < 0 ? ' · vencido' : ''}
                              </Tag>
                            )}
                            <span style={{ flex: 1 }} />
                            {can.saludEdit && (
                              <>
                                <button type="button" title="Editar" onClick={() => setExModal({ colab: c, id: x.id, data: Object.fromEntries(Object.keys(EXAMEN_VACIO).map((k) => [k, x[k] ?? ''])) })}
                                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: C.text2 }}><Pencil size={14} /></button>
                                <button type="button" title="Eliminar" onClick={() => setConfirm({ tipo: 'examen', colab: c, examen: x })}
                                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#b02020' }}><Trash2 size={14} /></button>
                              </>
                            )}
                          </div>
                          {x.resultado && <p style={{ fontSize: 12.5, color: C.dark, marginTop: 6 }}><b>Resultado:</b> {x.resultado}</p>}
                          {x.recomendaciones && <p style={{ fontSize: 12.5, color: C.dark, marginTop: 4, whiteSpace: 'pre-wrap' }}><b>Recomendaciones:</b> {x.recomendaciones}</p>}
                          {x.seguimiento && <p style={{ fontSize: 12.5, color: C.text2, marginTop: 4, whiteSpace: 'pre-wrap' }}><b>Seguimiento:</b> {x.seguimiento}</p>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    );
  };

  // ══════════════════════════════════════════════════════════════════
  //  FORMULARIO
  // ══════════════════════════════════════════════════════════════════
  const Formulario = () => {
    if (!form) return null;
    const d = form.data;
    const fotoActual = form.colab?.ficha?.foto_path && !quitarFoto ? fotoUrls[form.colab.ficha.foto_path] : null;
    const preview = previewNueva || fotoActual;
    const g2 = { display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' };
    return (
      <form onSubmit={guardar}>
        {/* Foto + identificación */}
        <div className="grid gap-4 md:grid-cols-[150px_minmax(0,1fr)]">
          <div style={{ textAlign: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <Avatar url={preview} nombre={d.nombre_completo || '?'} size={120} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
              <Btn variant="light" small onClick={() => fotoRef.current?.click()}><Camera size={13} />{preview ? 'Cambiar foto' : 'Subir foto'}</Btn>
              {preview && <Btn variant="danger" small onClick={() => { setFotoNueva(null); setQuitarFoto(true); }}><X size={13} />Quitar</Btn>}
            </div>
            <input ref={fotoRef} type="file" accept="image/jpeg,image/png,image/webp" hidden
              onChange={(e) => { const fl = e.target.files?.[0]; e.target.value = ''; if (fl) { setFotoNueva(fl); setQuitarFoto(false); } }} />
          </div>
          <div style={g2}>
            <Field label="Nombre completo" req span={2}>
              <input style={inputSt} value={d.nombre_completo} onChange={(e) => setF('nombre_completo', e.target.value)} required />
            </Field>
            <Field label="Cédula" req>
              <input style={inputSt} value={d.cedula} inputMode="numeric" onChange={(e) => setF('cedula', e.target.value)} required />
            </Field>
            <Field label="RUT">
              <input style={inputSt} value={d.rut} placeholder="Sí / No o número" onChange={(e) => setF('rut', e.target.value)} />
            </Field>
            <Field label="Código interno">
              <input style={inputSt} value={d.codigo} placeholder="IND-001" onChange={(e) => setF('codigo', e.target.value)} />
            </Field>
            <Field label="Cargo">
              <input style={inputSt} value={d.cargo} onChange={(e) => setF('cargo', e.target.value)} />
            </Field>
            <Field label="Departamento" req>
              <Sel value={d.departamento} onChange={(v) => setF('departamento', v)} options={DEPARTAMENTOS} />
            </Field>
          </div>
        </div>

        <SectionTitle icon={User}>Datos personales</SectionTitle>
        <div style={g2}>
          <Field label="Fecha de nacimiento"><input type="date" style={inputSt} value={d.fecha_nacimiento} onChange={(e) => setF('fecha_nacimiento', e.target.value)} /></Field>
          <Field label="Estado civil"><Sel value={d.estado_civil} onChange={(v) => setF('estado_civil', v)} options={ESTADOS_CIVILES} /></Field>
          <Field label="Tipo de sangre"><Sel value={d.tipo_sangre} onChange={(v) => setF('tipo_sangre', v)} options={TIPOS_SANGRE} /></Field>
          <Field label="Nivel educativo"><Sel value={d.nivel_educativo} onChange={(v) => setF('nivel_educativo', v)} options={NIVELES_EDUCATIVOS} /></Field>
          <Field label="Celular"><input style={inputSt} value={d.celular} inputMode="tel" onChange={(e) => setF('celular', e.target.value)} /></Field>
          <Field label="Correo"><input type="email" style={inputSt} value={d.email} onChange={(e) => setF('email', e.target.value)} /></Field>
          <Field label="Dirección"><input style={inputSt} value={d.direccion} onChange={(e) => setF('direccion', e.target.value)} /></Field>
          <Field label="Municipio"><input style={inputSt} value={d.municipio} placeholder="Riosucio" onChange={(e) => setF('municipio', e.target.value)} /></Field>
        </div>

        <SectionTitle icon={Phone}>Contacto de emergencia</SectionTitle>
        <div style={g2}>
          <Field label="Nombre"><input style={inputSt} value={d.contacto_emergencia_nombre} onChange={(e) => setF('contacto_emergencia_nombre', e.target.value)} /></Field>
          <Field label="Parentesco"><Sel value={d.contacto_emergencia_parentesco} onChange={(v) => setF('contacto_emergencia_parentesco', v)} options={PARENTESCOS} /></Field>
          <Field label="Teléfono"><input style={inputSt} value={d.contacto_emergencia_telefono} inputMode="tel" onChange={(e) => setF('contacto_emergencia_telefono', e.target.value)} /></Field>
        </div>

        <SectionTitle icon={Briefcase}>Contrato</SectionTitle>
        <div style={g2}>
          <Field label="Tipo de contrato"><Sel value={d.tipo_contrato} onChange={(v) => setF('tipo_contrato', v)} options={TIPOS_CONTRATO} /></Field>
          <Field label="N.° de contrato"><input style={inputSt} value={d.numero_contrato} onChange={(e) => setF('numero_contrato', e.target.value)} /></Field>
          <Field label="Inicio"><input type="date" style={inputSt} value={d.fecha_inicio_contrato} onChange={(e) => setF('fecha_inicio_contrato', e.target.value)} /></Field>
          <Field label="Fin"><input type="date" style={inputSt} value={d.fecha_fin_contrato} onChange={(e) => setF('fecha_fin_contrato', e.target.value)} /></Field>
          <Field label="Ubicación"><input style={inputSt} value={d.ubicacion} onChange={(e) => setF('ubicacion', e.target.value)} /></Field>
          {can.salarioEdit && (
            <>
              <Field label="Salario (COP)"><input type="number" min="0" step="1" style={inputSt} value={d.salario} onChange={(e) => setF('salario', e.target.value)} /></Field>
              <Field label="Banco"><input style={inputSt} value={d.banco} onChange={(e) => setF('banco', e.target.value)} /></Field>
              <Field label="N.° de cuenta"><input style={inputSt} value={d.numero_cuenta} inputMode="numeric" onChange={(e) => setF('numero_cuenta', e.target.value)} /></Field>
            </>
          )}
        </div>

        <SectionTitle icon={HeartPulse}>Seguridad social y SST</SectionTitle>
        <div style={g2}>
          <Field label="EPS"><input style={inputSt} value={d.eps} onChange={(e) => setF('eps', e.target.value)} /></Field>
          <Field label="Fondo de pensiones"><input style={inputSt} value={d.afp} onChange={(e) => setF('afp', e.target.value)} /></Field>
          <Field label="Fondo de cesantías"><input style={inputSt} value={d.fondo_cesantias} onChange={(e) => setF('fondo_cesantias', e.target.value)} /></Field>
          <Field label="ARL"><input style={inputSt} value={d.arl} onChange={(e) => setF('arl', e.target.value)} /></Field>
          <Field label="Fecha afiliación ARL"><input type="date" style={inputSt} value={d.fecha_afiliacion_arl} onChange={(e) => setF('fecha_afiliacion_arl', e.target.value)} /></Field>
          <Field label="Caja de compensación"><input style={inputSt} value={d.caja_compensacion} onChange={(e) => setF('caja_compensacion', e.target.value)} /></Field>
          <Field label="Examen de ingreso"><input type="date" style={inputSt} value={d.fecha_examen_ingreso} onChange={(e) => setF('fecha_examen_ingreso', e.target.value)} /></Field>
          <Field label="Próximo examen periódico"><input type="date" style={inputSt} value={d.fecha_proximo_examen} onChange={(e) => setF('fecha_proximo_examen', e.target.value)} /></Field>
        </div>

        <SectionTitle icon={Shirt}>Tallas de dotación / EPP</SectionTitle>
        <div style={g2}>
          <Field label="Camisa"><input style={inputSt} value={d.talla_camisa} placeholder="S, M, L…" onChange={(e) => setF('talla_camisa', e.target.value)} /></Field>
          <Field label="Pantalón"><input style={inputSt} value={d.talla_pantalon} onChange={(e) => setF('talla_pantalon', e.target.value)} /></Field>
          <Field label="Calzado"><input style={inputSt} value={d.talla_calzado} onChange={(e) => setF('talla_calzado', e.target.value)} /></Field>
        </div>

        {can.saludEdit && (
          <>
            <SectionTitle icon={Stethoscope}>Salud (dato sensible)</SectionTitle>
            <div style={g2}>
              <Field label="Peso (kg)"><input type="number" step="0.1" min="20" max="300" style={inputSt} value={d.salud.peso_kg} onChange={(e) => setSalud('peso_kg', e.target.value)} /></Field>
              <Field label="Estatura (cm)"><input type="number" step="0.1" min="100" max="230" style={inputSt} value={d.salud.estatura_cm} placeholder="163" onChange={(e) => setSalud('estatura_cm', e.target.value)} /></Field>
              <Field label="Fecha de medición"><input type="date" style={inputSt} value={d.salud.fecha_medicion} onChange={(e) => setSalud('fecha_medicion', e.target.value)} /></Field>
              <Field label="Medicamentos que consume"><input style={inputSt} value={d.salud.medicamentos} onChange={(e) => setSalud('medicamentos', e.target.value)} /></Field>
              <Field label="Enfermedad diagnosticada"><input style={inputSt} value={d.salud.enfermedades} onChange={(e) => setSalud('enfermedades', e.target.value)} /></Field>
              <Field label="Alergias"><input style={inputSt} value={d.salud.alergias} onChange={(e) => setSalud('alergias', e.target.value)} /></Field>
            </div>
            <p style={{ fontSize: 11.5, color: C.text3, marginTop: 4 }}>Los exámenes se registran desde la ficha → pestaña "Salud y exámenes".</p>
          </>
        )}

        <SectionTitle icon={Baby}>Hijos</SectionTitle>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {d.hijos.map((h, i) => (
            <div key={h.id || `n${i}`} style={{ display: 'grid', gap: 8, gridTemplateColumns: 'minmax(0,2fr) minmax(0,1.2fr) 90px 36px', alignItems: 'end' }}>
              <Field label={i === 0 ? 'Nombre' : ''}><input style={inputSt} value={h.nombre} onChange={(e) => setHijo(i, 'nombre', e.target.value)} /></Field>
              <Field label={i === 0 ? 'Fecha de nacimiento' : ''}><input type="date" style={inputSt} value={h.fecha_nacimiento || ''} onChange={(e) => setHijo(i, 'fecha_nacimiento', e.target.value)} /></Field>
              <Field label={i === 0 ? 'Edad' : ''}>
                <input type="number" min="0" max="80" style={{ ...inputSt, background: h.fecha_nacimiento ? '#f3f4f6' : 'white' }}
                  value={h.fecha_nacimiento ? (calcularEdad(h.fecha_nacimiento) ?? '') : (h.edad_registrada ?? '')}
                  disabled={!!h.fecha_nacimiento} title={h.fecha_nacimiento ? 'Se calcula con la fecha' : 'Solo si no hay fecha'}
                  onChange={(e) => setHijo(i, 'edad_registrada', e.target.value)} />
              </Field>
              <button type="button" onClick={() => delHijo(i)} title="Quitar" style={{
                height: 34, border: `1px solid #f0c9c9`, borderRadius: 8, background: 'white', color: '#b02020',
                display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
              }}><Trash2 size={14} /></button>
            </div>
          ))}
          <div><Btn variant="light" small onClick={addHijo}><Plus size={13} />Agregar hijo(a)</Btn></div>
        </div>

        <SectionTitle icon={FileText}>Observaciones</SectionTitle>
        <textarea rows={3} style={{ ...inputSt, resize: 'vertical' }} value={d.observaciones} onChange={(e) => setF('observaciones', e.target.value)} />

        {msg?.type === 'error' && msg.enForm && (
          <div className="flex items-start gap-2" style={{ marginTop: 12, borderRadius: 10, padding: '9px 12px', fontSize: 13, background: '#fef3e2', border: '1px solid #f3c98b', color: '#854f0b' }}>
            <AlertTriangle size={15} style={{ marginTop: 2 }} /><span>{msg.text}</span>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <Btn variant="light" onClick={() => setForm(null)} disabled={saving}>Cancelar</Btn>
          <Btn type="submit" disabled={saving}>{saving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}Guardar</Btn>
        </div>
      </form>
    );
  };

  // ══════════════════════════════════════════════════════════════════
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Encabezado */}
      <div style={{
        background: `linear-gradient(135deg, ${C.green} 0%, ${C.green}cc 100%)`,
        borderRadius: 14, padding: '20px 24px', color: 'white',
        display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap',
      }}>
        <div style={{ background: 'rgba(255,255,255,0.2)', borderRadius: 12, width: 46, height: 46, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Users size={22} color="white" />
        </div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h2 style={{ fontSize: 20, fontWeight: 800, marginBottom: 2 }}>Datos Colaboradores</h2>
          <p style={{ fontSize: 13, opacity: .85 }}>Información personal, contractual y familiar del equipo de INDECON S.A.S.</p>
        </div>
        {can.export && (
          <button type="button" onClick={descargarExcel} disabled={exportando || !formato || !lista.length}
            title={formato ? `Descargar ${etiquetaFormato(formato)} con los colaboradores filtrados` : 'Sin formato vinculado en Gestión Documental'}
            style={{
              background: 'rgba(255,255,255,.15)', color: 'white', border: '1px solid rgba(255,255,255,.5)', borderRadius: 10,
              padding: '9px 14px', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6,
              cursor: exportando || !formato ? 'not-allowed' : 'pointer', opacity: exportando || !formato ? .6 : 1,
            }}>
            {exportando ? <Loader2 size={15} className="animate-spin" /> : <FileSpreadsheet size={15} />}
            Excel {formato ? formato.code : ''}
          </button>
        )}
        {can.create && (
          <button type="button" onClick={() => abrirForm(null)} style={{
            background: 'white', color: C.green, border: 'none', borderRadius: 10, padding: '9px 16px',
            fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer',
          }}><Plus size={15} />Nuevo colaborador</button>
        )}
      </div>

      {/* Mensajes */}
      {msg && !msg.enForm && !msg.enExamen && (
        <div className="flex items-start gap-2" style={{
          borderRadius: 10, padding: '9px 12px', fontSize: 13,
          background: msg.type === 'error' ? '#fef3e2' : '#eef8f2',
          border: `1px solid ${msg.type === 'error' ? '#f3c98b' : C.mint}`,
          color: msg.type === 'error' ? '#854f0b' : C.green,
        }}>
          {msg.type === 'error' ? <AlertTriangle size={15} style={{ marginTop: 2 }} /> : <CheckCircle2 size={15} style={{ marginTop: 2 }} />}
          <span style={{ flex: 1 }}>{msg.text}</span>
          <button type="button" onClick={() => setMsg(null)}><X size={14} /></button>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2" style={{ color: '#854f0b', background: '#fef3e2', borderRadius: 10, padding: '9px 12px', fontSize: 13 }}>
          <AlertTriangle size={15} /> {error}
        </div>
      )}

      {/* Indicadores */}
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
        <Stat icon={Users} label="Colaboradores activos" value={stats.activos} color={C.green}
          active={!fRapido && fEstado === 'activos'} onClick={() => { setFRapido(null); setFEstado('activos'); }} />
        <Stat icon={Cake} label="Cumplen años este mes" value={stats.cumple} color="#be185d"
          active={fRapido === 'cumple'} onClick={() => { setFRapido(fRapido === 'cumple' ? null : 'cumple'); setFEstado('activos'); }} />
        <Stat icon={CalendarClock} label={`Contratos por vencer (${DIAS_AVISO_CONTRATO} días) o vencidos`} value={stats.contrato} color={C.amber}
          active={fRapido === 'contrato'} onClick={() => { setFRapido(fRapido === 'contrato' ? null : 'contrato'); setFEstado('activos'); }} />
        <Stat icon={Baby} label="Hijos registrados" value={stats.hijos} color={C.olive} />
      </div>

      {/* Filtros */}
      <div style={{
        background: 'white', borderRadius: 12, border: `1px solid ${C.border}`, padding: 10,
        display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center',
      }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search size={15} color={C.text3} style={{ position: 'absolute', left: 10, top: 9 }} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, cédula, cargo o código…"
            style={{ ...inputSt, paddingLeft: 32 }} />
        </div>
        <div style={{ width: 160 }}><Sel value={fDepto} onChange={setFDepto} options={DEPARTAMENTOS} placeholder="Todos los deptos." /></div>
        <div style={{ width: 190 }}><Sel value={fContrato} onChange={setFContrato} options={TIPOS_CONTRATO} placeholder="Todos los contratos" /></div>
        <div style={{ display: 'flex', background: C.cream, borderRadius: 8, padding: 3 }}>
          {[['activos', 'Activos'], ['retirados', 'Retirados'], ['todos', 'Todos']].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setFEstado(k)} style={{
              border: 'none', borderRadius: 6, padding: '5px 10px', fontSize: 12.5, cursor: 'pointer',
              background: fEstado === k ? C.green : 'transparent', color: fEstado === k ? 'white' : C.text2, fontWeight: fEstado === k ? 700 : 500,
            }}>{l}</button>
          ))}
        </div>
      </div>

      {/* Grilla */}
      {loading && !colaboradores.length ? (
        <div className="flex items-center justify-center gap-2 py-16" style={{ color: C.text3, fontSize: 13 }}>
          <Loader2 size={18} className="animate-spin" style={{ color: C.mint }} /> Cargando colaboradores…
        </div>
      ) : lista.length === 0 ? (
        <div style={{ background: 'white', borderRadius: 14, border: `2px dashed ${C.border}`, padding: '40px 20px', textAlign: 'center', color: C.text3, fontSize: 13 }}>
          No hay colaboradores con estos filtros.
        </div>
      ) : (
        <>
          <p style={{ fontSize: 12, color: C.text3 }}>{lista.length} colaborador{lista.length === 1 ? '' : 'es'}</p>
          <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))' }}>
            {lista.map((c) => <Tarjeta key={c.id} c={c} />)}
          </div>
        </>
      )}

      {/* ─── MODAL: Detalle ─── */}
      <Dialog open={!!colabDetalle && !form} onOpenChange={(o) => { if (!o && !saving) setDetalle(null); }}>
        <DialogContent className="sm:max-w-4xl max-h-[92vh] overflow-y-auto">
          <DialogTitle className="sr-only">Ficha del colaborador</DialogTitle>
          <DialogDescription className="sr-only">Datos personales, laborales e hijos</DialogDescription>
          {Detalle()}
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: Crear / editar ─── */}
      <Dialog open={!!form} onOpenChange={(o) => { if (!o && !saving) { setForm(null); setMsg(null); } }}>
        <DialogContent className="sm:max-w-3xl max-h-[92vh] overflow-y-auto">
          <DialogTitle style={{ fontSize: 18, color: C.dark }}>{form?.colab ? 'Editar colaborador' : 'Nuevo colaborador'}</DialogTitle>
          <DialogDescription style={{ fontSize: 13, color: C.text2 }}>
            {form?.colab ? 'Actualiza los datos y pulsa Guardar.' : 'Si la cédula ya existe en Evaluación de Competencias, se usará ese mismo registro.'}
          </DialogDescription>
          {Formulario()}
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: Confirmaciones ─── */}
      <Dialog open={!!confirm} onOpenChange={(o) => { if (!o && !saving) setConfirm(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogTitle style={{ fontSize: 17, color: C.dark }}>
            {confirm?.tipo === 'terminar' ? 'Terminar contrato' : confirm?.tipo === 'retirar' ? 'Marcar como retirado' : confirm?.tipo === 'examen' ? 'Eliminar examen' : 'Eliminar ficha'}
          </DialogTitle>
          <DialogDescription style={{ fontSize: 13, color: C.text2, marginTop: 4 }}>
            {confirm?.tipo === 'examen'
              ? <>Se eliminará el examen «{confirm?.examen?.tipo}{confirm?.examen?.fecha ? ` · ${fmtFecha(confirm.examen.fecha)}` : ''}» de {confirm?.colab?.nombre_completo}. No se puede deshacer.</>
              : confirm?.tipo === 'retirar'
              ? <>«{confirm?.colab?.nombre_completo}» quedará como retirado y dejará de aparecer en Evaluación de Competencias (sus evaluaciones se conservan). <b>No se envían correos.</b></>
              : confirm?.tipo === 'terminar'
              ? <>«{confirm?.colab?.nombre_completo}» quedará como retirado y dejará de aparecer en Evaluación de Competencias (sus evaluaciones se conservan). Se enviará un correo a <b>SST</b> para programar el examen de egreso y a <b>contabilidad</b> para iniciar la liquidación.</>
              : <>Se borrarán la ficha, la foto, los hijos y el salario de «{confirm?.colab?.nombre_completo}». No se puede deshacer. Su registro y evaluaciones en Competencias <b>no</b> se tocan.</>}
          </DialogDescription>
          {confirm?.tipo === 'retirar' && (
            <Field label="Fecha de retiro">
              <input type="date" style={inputSt} value={confirm.fecha || ''} onChange={(e) => setConfirm((c) => ({ ...c, fecha: e.target.value }))} />
            </Field>
          )}
          {confirm?.tipo === 'terminar' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 6 }}>
              <Field label="Fecha de terminación" req>
                <input type="date" style={inputSt} value={confirm.fecha || ''} onChange={(e) => setConfirm((c) => ({ ...c, fecha: e.target.value }))} />
              </Field>
              <Field label="Motivo">
                <Sel value={confirm.motivo} onChange={(v) => setConfirm((c) => ({ ...c, motivo: v }))} options={MOTIVOS_RETIRO} />
              </Field>
              <Field label="Detalle (opcional)">
                <input style={inputSt} value={confirm.detalle || ''} onChange={(e) => setConfirm((c) => ({ ...c, detalle: e.target.value }))} />
              </Field>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
            <Btn variant="light" onClick={() => setConfirm(null)} disabled={saving}>Cancelar</Btn>
            <Btn variant={confirm?.tipo === 'terminar' || confirm?.tipo === 'retirar' ? 'amber' : 'danger'} onClick={ejecutarConfirm}
              disabled={saving || ((confirm?.tipo === 'terminar' || confirm?.tipo === 'retirar') && !confirm?.fecha)}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : (confirm?.tipo === 'terminar' || confirm?.tipo === 'retirar') ? <UserX size={14} /> : <Trash2 size={14} />}
              {confirm?.tipo === 'terminar' ? 'Terminar contrato' : confirm?.tipo === 'retirar' ? 'Marcar retirado' : 'Eliminar'}
            </Btn>
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── MODAL: Examen ─── */}
      <Dialog open={!!exModal} onOpenChange={(o) => { if (!o && !saving) { setExModal(null); setMsg(null); } }}>
        <DialogContent className="sm:max-w-xl max-h-[92vh] overflow-y-auto">
          <DialogTitle style={{ fontSize: 17, color: C.dark }}>{exModal?.id ? 'Editar examen' : 'Registrar examen'}</DialogTitle>
          <DialogDescription style={{ fontSize: 13, color: C.text2 }}>{exModal?.colab?.nombre_completo}</DialogDescription>
          {exModal && (
            <form onSubmit={guardarExamen}>
              <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))' }}>
                <Field label="Tipo" req><Sel value={exModal.data.tipo} onChange={(v) => setEx('tipo', v)} options={TIPOS_EXAMEN} /></Field>
                <Field label="Fecha"><input type="date" style={inputSt} value={exModal.data.fecha} onChange={(e) => setEx('fecha', e.target.value)} /></Field>
                <Field label="Próximo control"><input type="date" style={inputSt} value={exModal.data.proximo_control} onChange={(e) => setEx('proximo_control', e.target.value)} /></Field>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 10 }}>
                <Field label="Resultado / concepto"><textarea rows={2} style={{ ...inputSt, resize: 'vertical' }} value={exModal.data.resultado} onChange={(e) => setEx('resultado', e.target.value)} /></Field>
                <Field label="Recomendaciones"><textarea rows={3} style={{ ...inputSt, resize: 'vertical' }} value={exModal.data.recomendaciones} onChange={(e) => setEx('recomendaciones', e.target.value)} /></Field>
                <Field label="Seguimiento"><textarea rows={2} style={{ ...inputSt, resize: 'vertical' }} value={exModal.data.seguimiento} onChange={(e) => setEx('seguimiento', e.target.value)} /></Field>
              </div>
              {msg?.type === 'error' && msg.enExamen && (
                <div className="flex items-start gap-2" style={{ marginTop: 12, borderRadius: 10, padding: '9px 12px', fontSize: 13, background: '#fef3e2', border: '1px solid #f3c98b', color: '#854f0b' }}>
                  <AlertTriangle size={15} style={{ marginTop: 2 }} /><span>{msg.text}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
                <Btn variant="light" onClick={() => setExModal(null)} disabled={saving}>Cancelar</Btn>
                <Btn type="submit" disabled={saving}>{saving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}Guardar</Btn>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
