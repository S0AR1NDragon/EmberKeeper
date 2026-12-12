#!/usr/bin/env node
// Test double: writes a valid PNG, optionally verifies inpainting inputs.
const fs = require('node:fs');
const { deflateSync } = require('node:zlib');
const args = process.argv.slice(2);
const get = name => args[args.indexOf(name) + 1];
const prompt = get('--prompt');
if (prompt === 'fail') process.exit(3);
if (prompt === 'hang') { setInterval(() => {}, 1000); return; }
if (prompt === 'edit') {
  if (!fs.existsSync(get('--init-img')) || !fs.existsSync(get('--mask')) || get('--strength') !== '0.65') process.exit(4);
}
function chunk(type, bytes) {
  const data=Buffer.concat([Buffer.from(type),bytes]);
  let crc=0xffffffff;
  for(const b of data) {crc^=b;for(let i=0;i<8;i++)crc=(crc&1)?(crc>>>1)^0xedb88320:crc>>>1;}
  const length=Buffer.alloc(4),sum=Buffer.alloc(4); length.writeUInt32BE(bytes.length);sum.writeUInt32BE((crc^0xffffffff)>>>0);
  return Buffer.concat([length,data,sum]);
}
const width=Number(get('--width')),height=Number(get('--height'));
const header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;
const image=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.alloc((width*3+1)*height))),chunk('IEND',Buffer.alloc(0))]);
if (prompt === 'bad image') image[0]=0;
fs.writeFileSync(get('--output'),image);
