import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLabel, serialFromLabel, eanFromLabel, normalizeSerial } from './label.ts';

test('QR de etiqueta: EAN, lote y serie', () => {
  const p = parseLabel('SOGRIB090200E%2610%%1851851')!;
  assert.equal(p.kind, 'qr');
  if (p.kind !== 'qr') return;
  assert.equal(p.ean, 'SOGRIB090200E');
  assert.equal(p.lote, '2610');
  assert.equal(p.serial, '1851851');
  assert.equal(serialFromLabel(p), '1851851');
  assert.equal(eanFromLabel(p), 'SOGRIB090200E');
});

test('código común sin %', () => {
  const p = parseLabel('  0001234\r\n')!;
  assert.equal(p.kind, 'plain');
  assert.equal(serialFromLabel(p), '1234'); // quita ceros a la izquierda
  assert.equal(eanFromLabel(p), '0001234'); // el EAN se deja tal cual
});

test('QR sin lote', () => {
  const p = parseLabel('ABC%%999')!;
  assert.equal(p.kind === 'qr' && p.lote, null);
  assert.equal(serialFromLabel(p), '999');
});

test('QR incompleto o vacío se descarta', () => {
  assert.equal(parseLabel('ABC%2610%%'), null);
  assert.equal(parseLabel('%2610%%123'), null);
  assert.equal(parseLabel('   '), null);
});

test('no se decodifica como URL', () => {
  const p = parseLabel('X%26%%7')!;
  assert.equal(p.kind === 'qr' && p.lote, '26');
});

test('normalizeSerial', () => assert.equal(normalizeSerial('000'), ''));
