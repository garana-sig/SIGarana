// src/utils/exportColaboradores.js
// ═══════════════════════════════════════════════════════════════════════
// Exporta Datos Colaboradores sobre el formato vigente de Gestión Documental
// (formato_vinculado 'base_datos_empleados' → hoy RE-GH-04 v1).
//
// Hoja "base de datos" — fila 7 grupos, fila 8 columnas, datos desde la fila 9
// (filas 9..34 ya formateadas; si hay más colaboradores se copia el estilo):
//   A RUT · B NIT/CC · C NOMBRE · D RH · E TALLA · F CARGO · G CIUDAD
//   H DIRECCIÓN · I TELÉFONO · J CORREO · K BANCO · L N.° CUENTA
//   M TIPO CONTRATO · N N.° CONTRATO · O F. VINCULACIÓN · P F. TERMINACIÓN
//   Q ARL · R SALUD · S PENSIÓN · T CESANTÍAS
//   U CONTACTO NOMBRE · V TELÉFONO · W PARENTESCO
// B6 = "FECHA DE ACTUALIZACIÓN: dd/mm/aaaa"
//
// Banco y cuenta solo salen si el usuario tiene permiso de salario
// (si no, RLS no los devuelve y quedan vacíos).
// ═══════════════════════════════════════════════════════════════════════
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { descargarPlantilla } from '@/hooks/useFormatoVinculado';
import { fmtFecha } from '@/hooks/useColaboradores';

const SHEET_NAME = 'base de datos';
const DATA_START_ROW = 9;
const PLANTILLA_ULTIMA = 34;      // última fila con formato en la plantilla
const COLS = 'ABCDEFGHIJKLMNOPQRSTUVW'.split('');

const clonar = (o) => JSON.parse(JSON.stringify(o || {}));

const copiarEstiloFila = (ws, desde, hasta) => {
  const src = ws.getRow(desde);
  const dst = ws.getRow(hasta);
  dst.height = src.height;
  COLS.forEach((c) => { dst.getCell(c).style = clonar(src.getCell(c).style); });
};

const poner = (cell, val, h = 'left') => {
  cell.value = val === undefined || val === '' ? null : val;
  cell.style = { ...clonar(cell.style), alignment: { horizontal: h, vertical: 'middle', wrapText: true } };
};

const talla = (f) => [
  f.talla_camisa && `Camisa ${f.talla_camisa}`,
  f.talla_pantalon && `Pantalón ${f.talla_pantalon}`,
  f.talla_calzado && `Calzado ${f.talla_calzado}`,
].filter(Boolean).join(' · ') || null;

/**
 * @param {Array}  colaboradores  lista del hook useColaboradores (ya filtrada en pantalla)
 * @param {object} formato        documento vinculado (useFormato('base_datos_empleados'))
 */
export const exportColaboradores = async (colaboradores, formato) => {
  const buf = await descargarPlantilla(formato);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet(SHEET_NAME) || wb.worksheets[0];
  if (!ws) throw new Error(`No se encontró la hoja "${SHEET_NAME}" en ${formato.code}.`);

  // Fecha de actualización
  const hoy = new Date();
  const hoyTxt = hoy.toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' });
  ws.getCell('B6').value = `FECHA DE ACTUALIZACIÓN: ${hoyTxt}`;

  const lista = [...colaboradores].sort((a, b) => a.nombre_completo.localeCompare(b.nombre_completo, 'es'));

  lista.forEach((c, i) => {
    const r = DATA_START_ROW + i;
    if (r > PLANTILLA_ULTIMA) copiarEstiloFila(ws, PLANTILLA_ULTIMA, r);
    const f = c.ficha || {};
    const p = c.pago || {};
    const row = ws.getRow(r);
    poner(row.getCell('A'), f.rut, 'center');
    poner(row.getCell('B'), c.cedula ? Number(c.cedula) : null, 'center');
    row.getCell('B').numFmt = '0';
    poner(row.getCell('C'), c.nombre_completo);
    poner(row.getCell('D'), f.tipo_sangre, 'center');
    poner(row.getCell('E'), talla(f));
    poner(row.getCell('F'), c.cargo);
    poner(row.getCell('G'), f.municipio);
    poner(row.getCell('H'), f.direccion);
    poner(row.getCell('I'), f.celular, 'center');
    poner(row.getCell('J'), f.email);
    poner(row.getCell('K'), p.banco);
    poner(row.getCell('L'), p.numero_cuenta, 'center');
    poner(row.getCell('M'), f.tipo_contrato, 'center');
    poner(row.getCell('N'), f.numero_contrato, 'center');
    poner(row.getCell('O'), f.fecha_inicio_contrato ? fmtFecha(f.fecha_inicio_contrato) : null, 'center');
    poner(row.getCell('P'), f.fecha_fin_contrato ? fmtFecha(f.fecha_fin_contrato) : null, 'center');
    poner(row.getCell('Q'), f.arl);
    poner(row.getCell('R'), f.eps);
    poner(row.getCell('S'), f.afp);
    poner(row.getCell('T'), f.fondo_cesantias);
    poner(row.getCell('U'), f.contacto_emergencia_nombre);
    poner(row.getCell('V'), f.contacto_emergencia_telefono, 'center');
    poner(row.getCell('W'), f.contacto_emergencia_parentesco, 'center');
    row.commit?.();
  });

  const out = await wb.xlsx.writeBuffer();
  const stamp = `${hoy.getFullYear()}${String(hoy.getMonth() + 1).padStart(2, '0')}${String(hoy.getDate()).padStart(2, '0')}`;
  saveAs(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `${formato.code}_BASE_DATOS_EMPLEADOS_${stamp}.xlsx`);
};
