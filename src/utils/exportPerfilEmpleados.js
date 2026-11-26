// src/utils/exportPerfilEmpleados.js
// ═══════════════════════════════════════════════════════════════════════
// Exporta el PERFIL DE EMPLEADOS sobre el formato vigente de Gestión Documental
// (formato_vinculado 'perfil_empleados' → hoy RE-GS-01 v1, versión reorganizada).
//
// Hoja "DATOS DE EMPLEADOS" — fila 4 grupos, fila 5 columnas, datos desde la 6:
//   A N°
//   B:P  DATOS PERSONALES  (nombre, cédula, nacimiento, edad, RH, cargo, inicio
//        contrato, antigüedad, talla pantalón, talla camisa, teléfono, contacto
//        familiar, dirección, estado civil, hijos)
//   Q:W  SALUD             (peso, estatura, IMC, clasificación, medicamentos,
//        enfermedad, alergias)
//   X:AH SST Y EXÁMENES    (ingreso, recomendaciones ingreso, TODAS las fechas
//        de exámenes periódicos, recomendaciones y seguimiento del último,
//        última optometría, control optometría, espirometría, complementarios,
//        próximo periódico, otras asistencias)
// Una sola hoja. A3 = "FECHA DE ACTUALIZACIÓN: dd/mm/aaaa"
//
// Salud y exámenes solo salen si el usuario tiene permiso :salud
// (si no, RLS no los devuelve y esas columnas quedan vacías).
// ═══════════════════════════════════════════════════════════════════════
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { descargarPlantilla } from '@/hooks/useFormatoVinculado';
import { fmtFecha, calcularEdad, edadHijo, calcularIMC, parseLocalDate } from '@/hooks/useColaboradores';

const HOJA_DATOS = 'DATOS DE EMPLEADOS';
const DATA_START_ROW = 6;
const COLS_DATOS = 34;   // A..AH

const clonar = (o) => JSON.parse(JSON.stringify(o || {}));
const f = (d) => (d ? fmtFecha(d) : null);

const copiarEstiloFila = (ws, desde, hasta, ncols) => {
  const src = ws.getRow(desde);
  const dst = ws.getRow(hasta);
  for (let c = 1; c <= ncols; c++) dst.getCell(c).style = clonar(src.getCell(c).style);
};

// Última fila con formato (bordes) de la plantilla
const ultimaFilaConFormato = (ws, ncols) => {
  let last = DATA_START_ROW;
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    if (n >= DATA_START_ROW && row.getCell(ncols).border?.left) last = n;
  });
  return last;
};

const poner = (row, col, val, h = 'left') => {
  const cell = row.getCell(col);
  cell.value = val === undefined || val === '' ? null : val;
  cell.style = { ...clonar(cell.style), alignment: { horizontal: h, vertical: 'top', wrapText: true } };
};

const anios = (fechaISO) => {
  const d = parseLocalDate(fechaISO);
  if (!d) return null;
  const h = new Date();
  let a = h.getFullYear() - d.getFullYear();
  if (h.getMonth() < d.getMonth() || (h.getMonth() === d.getMonth() && h.getDate() < d.getDate())) a--;
  return a < 0 ? 0 : a;
};

// Exámenes vienen ordenados por fecha desc desde el hook
const ultimo = (exs, tipo, cond = () => true) => exs.find((x) => x.tipo === tipo && cond(x)) || null;

/**
 * @param {Array}  colaboradores  lista del hook useColaboradores (ya filtrada en pantalla)
 * @param {object} formato        documento vinculado (useFormato('perfil_empleados'))
 */
export const exportPerfilEmpleados = async (colaboradores, formato) => {
  const buf = await descargarPlantilla(formato);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet(HOJA_DATOS);
  // La versión reorganizada tiene "PESO (kg)" en Q5; el archivo anterior no
  if (!ws || !String(ws.getCell('Q5').value || '').toUpperCase().startsWith('PESO')) {
    throw new Error(`El archivo de ${formato.code} en Gestión Documental no es la versión reorganizada. Reemplázalo por el formato nuevo.`);
  }

  const hoy = new Date();
  const hoyTxt = hoy.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' });
  ws.getCell('A3').value = `FECHA DE ACTUALIZACIÓN: ${hoyTxt}`;

  const lista = [...colaboradores].sort((a, b) => a.nombre_completo.localeCompare(b.nombre_completo, 'es'));

  // ── Hoja 1: un colaborador por fila ─────────────────────────────────
  const ultDatos = ultimaFilaConFormato(ws, COLS_DATOS);
  lista.forEach((c, i) => {
    const r = DATA_START_ROW + i;
    if (r > ultDatos) copiarEstiloFila(ws, ultDatos, r, COLS_DATOS);
    const fi = c.ficha || {};
    const sa = c.salud || {};
    const exs = c.examenes || [];
    const row = ws.getRow(r);

    const hijos = c.hijos || [];
    const edadesHijos = hijos.map(edadHijo).filter((e) => e != null);
    const txtHijos = hijos.length
      ? `${hijos.length}${edadesHijos.length ? ` (${edadesHijos.join(', ')} años)` : ''}`
      : 'Ninguno';
    const contacto = [
      fi.contacto_emergencia_nombre,
      fi.contacto_emergencia_parentesco && `(${fi.contacto_emergencia_parentesco})`,
      fi.contacto_emergencia_telefono,
    ].filter(Boolean).join(' ') || null;
    const imc = calcularIMC(sa.peso_kg, sa.estatura_cm);

    const ing = ultimo(exs, 'Ingreso');
    const fechasPer = exs.filter((x) => x.tipo === 'Periódico' && x.fecha)
      .map((x) => x.fecha).sort().map(f).join('   ') || null;   // antigua → reciente
    const perRec = ultimo(exs, 'Periódico', (x) => x.recomendaciones);
    const perSeg = ultimo(exs, 'Periódico', (x) => x.seguimiento);
    const opt = ultimo(exs, 'Optometría');
    const esp = ultimo(exs, 'Espirometría');
    const comp = exs.filter((x) => x.tipo === 'Complementario')
      .map((x) => [f(x.fecha), x.resultado].filter(Boolean).join(' · ')).filter(Boolean).join(' | ') || null;
    const otros = exs.filter((x) => x.tipo === 'Otro')
      .map((x) => [f(x.fecha), x.resultado].filter(Boolean).join(' · ')).filter(Boolean).join(' | ') || null;

    poner(row, 1, i + 1, 'center');
    // Datos personales
    poner(row, 2, c.nombre_completo);
    poner(row, 3, c.cedula ? Number(c.cedula) : null, 'center'); row.getCell(3).numFmt = '0';
    poner(row, 4, f(fi.fecha_nacimiento), 'center');
    poner(row, 5, calcularEdad(fi.fecha_nacimiento), 'center');
    poner(row, 6, fi.tipo_sangre, 'center');
    poner(row, 7, c.cargo);
    poner(row, 8, f(fi.fecha_inicio_contrato || c.fecha_ingreso), 'center');
    poner(row, 9, anios(fi.fecha_inicio_contrato || c.fecha_ingreso), 'center');
    poner(row, 10, fi.talla_pantalon, 'center');
    poner(row, 11, fi.talla_camisa, 'center');
    poner(row, 12, fi.celular, 'center');
    poner(row, 13, contacto);
    poner(row, 14, [fi.direccion, fi.municipio].filter(Boolean).join(' · ') || null);
    poner(row, 15, fi.estado_civil, 'center');
    poner(row, 16, txtHijos);
    // Salud
    poner(row, 17, sa.peso_kg != null ? Number(sa.peso_kg) : null, 'center');
    poner(row, 18, sa.estatura_cm != null ? Number(sa.estatura_cm) : null, 'center');
    poner(row, 19, imc?.valor ?? null, 'center');
    poner(row, 20, imc?.categoria ?? null, 'center');
    poner(row, 21, sa.medicamentos);
    poner(row, 22, sa.enfermedades);
    poner(row, 23, sa.alergias);
    // SST y exámenes
    poner(row, 24, f(ing?.fecha || fi.fecha_examen_ingreso), 'center');
    poner(row, 25, ing?.recomendaciones);
    poner(row, 26, fechasPer, 'center');
    poner(row, 27, perRec?.recomendaciones);
    poner(row, 28, perSeg?.seguimiento);
    poner(row, 29, opt ? [f(opt.fecha), opt.resultado].filter(Boolean).join(' · ') : null);
    poner(row, 30, opt?.seguimiento);
    poner(row, 31, esp ? [f(esp.fecha), esp.resultado].filter(Boolean).join(' · ') : null);
    poner(row, 32, comp);
    poner(row, 33, f(fi.fecha_proximo_examen), 'center');
    poner(row, 34, otros);
  });

  const out = await wb.xlsx.writeBuffer();
  const stamp = `${hoy.getFullYear()}${String(hoy.getMonth() + 1).padStart(2, '0')}${String(hoy.getDate()).padStart(2, '0')}`;
  saveAs(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `${formato.code}_PERFIL_EMPLEADOS_${stamp}.xlsx`);
};
