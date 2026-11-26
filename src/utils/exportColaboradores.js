// src/utils/exportColaboradores.js
// ═══════════════════════════════════════════════════════════════════════
// Exporta Datos Colaboradores sobre el formato vigente de Gestión Documental
// (formato_vinculado 'base_datos_empleados' → RE-GH-04 BASE DE DATOS EMPLEADOS,
// versión unificada nov 2026: TODOS los campos en una sola hoja).
//
// Hoja "base de datos" — fila 4 grupos, fila 5 columnas, datos desde la fila 6:
//   A      N°
//   B:P    IDENTIFICACIÓN Y DATOS PERSONALES (nombre, NIT/CC, RUT, nacimiento,
//          edad, RH, cargo, estado civil, hijos, tallas, ciudad, dirección,
//          teléfono, correo)
//   Q:S    CONTACTO FAMILIAR (nombre, teléfono, parentesco)
//   T:Z    CONDICIONES DE VINCULACIÓN (tipo y n.° de contrato, vinculación,
//          terminación, antigüedad, banco, n.° de cuenta)
//   AA:AD  AFILIACIONES (ARL, EPS, pensión, cesantías)
//   AE:AK  SALUD (peso, estatura, IMC, clasificación, medicamentos,
//          enfermedad, alergias)
//   AL:AV  SST Y EXÁMENES (ingreso, recomendaciones ingreso, fechas de
//          periódicos, recomendaciones y seguimiento del último, optometría,
//          control, espirometría, complementarios, próximo periódico, otras)
// A3 = "FECHA DE ACTUALIZACIÓN: dd/mm/aaaa"
//
// Banco/cuenta solo salen con permiso :salario y salud/exámenes con :salud
// (sin permiso, RLS no los devuelve y esas columnas quedan vacías).
// ═══════════════════════════════════════════════════════════════════════
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { descargarPlantilla } from '@/hooks/useFormatoVinculado';
import { fmtFecha, calcularEdad, edadHijo, calcularIMC, parseLocalDate } from '@/hooks/useColaboradores';

const SHEET_NAME = 'base de datos';
const DATA_START_ROW = 6;
const NCOLS = 48;   // A..AV

const clonar = (o) => JSON.parse(JSON.stringify(o || {}));
const f = (d) => (d ? fmtFecha(d) : null);

const copiarEstiloFila = (ws, desde, hasta) => {
  const src = ws.getRow(desde);
  const dst = ws.getRow(hasta);
  dst.height = src.height;
  for (let c = 1; c <= NCOLS; c++) dst.getCell(c).style = clonar(src.getCell(c).style);
};

const ultimaFilaConFormato = (ws) => {
  let last = DATA_START_ROW;
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    if (n >= DATA_START_ROW && row.getCell(NCOLS).border?.left) last = n;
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
const lista = (exs, tipo) => exs.filter((x) => x.tipo === tipo)
  .map((x) => [f(x.fecha), x.resultado].filter(Boolean).join(' · ')).filter(Boolean).join(' | ') || null;

/**
 * @param {Array}  colaboradores  lista del hook useColaboradores (ya filtrada en pantalla)
 * @param {object} formato        documento vinculado (useFormato('base_datos_empleados'))
 */
export const exportColaboradores = async (colaboradores, formato) => {
  const buf = await descargarPlantilla(formato);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet(SHEET_NAME) || wb.worksheets[0];
  // La versión unificada tiene "PESO (kg)" en AE5
  if (!ws || !String(ws.getCell('AE5').value || '').toUpperCase().startsWith('PESO')) {
    throw new Error(`El archivo de ${formato.code} en Gestión Documental no es la versión unificada. Reemplázalo por el formato nuevo.`);
  }

  const hoy = new Date();
  const hoyTxt = hoy.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' });
  ws.getCell('A3').value = `FECHA DE ACTUALIZACIÓN: ${hoyTxt}`;

  const filas = [...colaboradores].sort((a, b) => a.nombre_completo.localeCompare(b.nombre_completo, 'es'));
  const ultFormato = ultimaFilaConFormato(ws);

  filas.forEach((c, i) => {
    const r = DATA_START_ROW + i;
    if (r > ultFormato) copiarEstiloFila(ws, ultFormato, r);
    const fi = c.ficha || {};
    const p = c.pago || {};
    const sa = c.salud || {};
    const exs = c.examenes || [];
    const row = ws.getRow(r);

    const hijos = c.hijos || [];
    const edades = hijos.map(edadHijo).filter((e) => e != null);
    const txtHijos = hijos.length ? `${hijos.length}${edades.length ? ` (${edades.join(', ')} años)` : ''}` : 'Ninguno';
    const imc = calcularIMC(sa.peso_kg, sa.estatura_cm);
    const ing = ultimo(exs, 'Ingreso');
    const perRec = ultimo(exs, 'Periódico', (x) => x.recomendaciones);
    const perSeg = ultimo(exs, 'Periódico', (x) => x.seguimiento);
    const fechasPer = exs.filter((x) => x.tipo === 'Periódico' && x.fecha).map((x) => x.fecha).sort().map(f).join('   ') || null;
    const opt = ultimo(exs, 'Optometría');
    const esp = ultimo(exs, 'Espirometría');

    let k = 1;
    const put = (v, h) => poner(row, k++, v, h);
    // A
    put(i + 1, 'center');
    // B:P Identificación y datos personales
    put(c.nombre_completo);
    put(c.cedula ? Number(c.cedula) : null, 'center'); row.getCell(3).numFmt = '0';
    put(fi.rut, 'center');
    put(f(fi.fecha_nacimiento), 'center');
    put(calcularEdad(fi.fecha_nacimiento), 'center');
    put(fi.tipo_sangre, 'center');
    put(c.cargo);
    put(fi.estado_civil, 'center');
    put(txtHijos);
    put(fi.talla_pantalon, 'center');
    put(fi.talla_camisa, 'center');
    put(fi.municipio);
    put(fi.direccion);
    put(fi.celular, 'center');
    put(fi.email);
    // Q:S Contacto familiar
    put(fi.contacto_emergencia_nombre);
    put(fi.contacto_emergencia_telefono, 'center');
    put(fi.contacto_emergencia_parentesco, 'center');
    // T:Z Vinculación
    put(fi.tipo_contrato, 'center');
    put(fi.numero_contrato, 'center');
    put(f(fi.fecha_inicio_contrato || c.fecha_ingreso), 'center');
    put(f(fi.fecha_fin_contrato), 'center');
    put(anios(fi.fecha_inicio_contrato || c.fecha_ingreso), 'center');
    put(p.banco);
    put(p.numero_cuenta, 'center');
    // AA:AD Afiliaciones
    put(fi.arl);
    put(fi.eps);
    put(fi.afp);
    put(fi.fondo_cesantias);
    // AE:AK Salud
    put(sa.peso_kg != null ? Number(sa.peso_kg) : null, 'center');
    put(sa.estatura_cm != null ? Number(sa.estatura_cm) : null, 'center');
    put(imc?.valor ?? null, 'center');
    put(imc?.categoria ?? null, 'center');
    put(sa.medicamentos);
    put(sa.enfermedades);
    put(sa.alergias);
    // AL:AV SST y exámenes
    put(f(ing?.fecha || fi.fecha_examen_ingreso), 'center');
    put(ing?.recomendaciones);
    put(fechasPer, 'center');
    put(perRec?.recomendaciones);
    put(perSeg?.seguimiento);
    put(opt ? [f(opt.fecha), opt.resultado].filter(Boolean).join(' · ') : null);
    put(opt?.seguimiento);
    put(esp ? [f(esp.fecha), esp.resultado].filter(Boolean).join(' · ') : null);
    put(lista(exs, 'Complementario'));
    put(f(fi.fecha_proximo_examen), 'center');
    put(lista(exs, 'Otro'));
  });

  const out = await wb.xlsx.writeBuffer();
  const stamp = `${hoy.getFullYear()}${String(hoy.getMonth() + 1).padStart(2, '0')}${String(hoy.getDate()).padStart(2, '0')}`;
  saveAs(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `${formato.code}_BASE_DATOS_EMPLEADOS_${stamp}.xlsx`);
};
