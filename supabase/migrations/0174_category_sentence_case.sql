-- 0174: sentence-case the seeded service-category names still in Title Case from 0001.
-- Each row is renamed only while it still equals its seeded value, so admin edits are never
-- overwritten and re-running the migration changes nothing. Acronyms (AC) stay upper case.

update public.categories as c
   set name = m.new_name
  from (values
    ('ac-repair', 'AC Repair', 'AC repair'),
    ('house-cleaning', 'House Cleaning', 'Home cleaning'),
    ('water-tank-cleaning', 'Water Tank Cleaning', 'Water tank cleaning'),
    ('car-mechanic', 'Car Mechanic', 'Car mechanic'),
    ('bike-mechanic', 'Bike Mechanic', 'Bike mechanic'),
    ('appliance-repair', 'Appliance Repair', 'Appliance repair'),
    ('pest-control', 'Pest Control', 'Pest control')
  ) as m(slug, old_name, new_name)
 where c.slug = m.slug
   and c.name = m.old_name;
