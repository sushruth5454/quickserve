import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const migration = fs.readFileSync(
  path.join(here, '..', 'migrations', '0174_category_sentence_case.sql'),
  'utf8',
);

const db = new PGlite();
await db.exec(`
  create schema public;
  create table public.categories (id uuid primary key default gen_random_uuid(), slug text not null unique, name text not null);
  insert into public.categories (slug, name) values
    ('ac-repair', 'AC Repair'),
    ('house-cleaning', 'House Cleaning'),
    ('water-tank-cleaning', 'Water Tank Cleaning'),
    ('car-mechanic', 'Car Mechanic'),
    ('bike-mechanic', 'Bike Mechanic'),
    ('appliance-repair', 'Appliance Repair'),
    ('pest-control', 'Pest Control'),
    ('electrician', 'Electrician'),
    ('plumber', 'Plumber');
  update public.categories set name = 'Car mechanic specialists' where slug = 'car-mechanic';
`);

await db.exec(migration);
await db.exec(migration);

const { rows } = await db.query('select slug, name from public.categories order by slug');
const nameOf = Object.fromEntries(rows.map((row) => [row.slug, row.name]));

const expected = {
  'ac-repair': 'AC repair',
  'house-cleaning': 'Home cleaning',
  'water-tank-cleaning': 'Water tank cleaning',
  'pest-control': 'Pest control',
  'car-mechanic': 'Car mechanic specialists',
  'bike-mechanic': 'Bike mechanic',
  'appliance-repair': 'Appliance repair',
  'electrician': 'Electrician',
  'plumber': 'Plumber',
};
let failures = 0;
for (const [slug, name] of Object.entries(expected)) {
  const pass = nameOf[slug] === name;
  if (!pass) failures++;
  console.log(`${pass ? 'ok  ' : 'FAIL'}: ${slug} is '${nameOf[slug]}' (expected '${name}')`);
}

await db.close();
if (failures > 0) {
  console.error(`${failures} category sentence-case assertion(s) failed`);
  process.exit(1);
}
