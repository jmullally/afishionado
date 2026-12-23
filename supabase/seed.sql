-- Starter catalog. Run after every file in migrations/. Safe to re-run: existing brands are skipped.
-- Product names are a starting point; edit or add tins in the Supabase table editor.

insert into public.brands (name, country) values
  ('Ortiz', 'Spain'),
  ('José Gourmet', 'Portugal'),
  ('Fishwife', 'USA'),
  ('Patagonia Provisions', 'USA'),
  ('Matiz', 'Spain'),
  ('Conservas de Cambados', 'Spain'),
  ('Nuri', 'Portugal'),
  ('Minerva', 'Portugal'),
  ('Ramón Peña', 'Spain'),
  ('King Oscar', 'Norway'),
  ('Season', 'USA'),
  ('Wild Planet', 'USA'),
  ('Crown Prince', 'USA'),
  ('Cole''s', 'USA'),
  ('Scout', 'Canada'),
  ('Tonnino', 'Italy'),
  ('Ati Manel', 'Portugal'),
  ('Espinaler', 'Spain'),
  ('Henry & Lisa''s', 'USA'),
  ('Ekone', 'USA'),
  ('Da Morgada', 'Portugal'),
  ('Callipo', 'Italy')
on conflict do nothing;

insert into public.products (brand_id, name, species, subspecies, packings)
select b.id, p.name, p.species, p.subspecies, p.packings
from (values
  ('Ortiz', 'Bonito del Norte', 'tuna', 'albacore', array['olive oil']),
  ('Ortiz', 'Sardines in Olive Oil', 'sardines', null, array['olive oil']),
  ('Ortiz', 'Anchovies in Olive Oil', 'anchovies', null, array['olive oil']),
  ('Ortiz', 'Mackerel Fillets in Olive Oil', 'mackerel', null, array['olive oil']),
  ('José Gourmet', 'Sardines in Olive Oil', 'sardines', null, array['olive oil']),
  ('José Gourmet', 'Spiced Small Sardines', 'sardines', null, array['spicy']),
  ('José Gourmet', 'Mackerel Fillets in Olive Oil', 'mackerel', null, array['olive oil']),
  ('José Gourmet', 'Squid in Ink', 'squid', null, array['ink']),
  ('Fishwife', 'Smoked Atlantic Salmon', 'salmon', 'atlantic', array['olive oil', 'smoked']),
  ('Fishwife', 'Smoked Rainbow Trout', 'trout', 'rainbow', array['olive oil', 'smoked']),
  ('Fishwife', 'Slow-Smoked Sardines with Chili Crisp', 'sardines', null, array['spicy', 'smoked']),
  ('Patagonia Provisions', 'Mussels in Lemon Herb Olive Oil', 'mussels', null, array['lemon', 'olive oil']),
  ('Patagonia Provisions', 'Mussels in Savory Escabeche', 'mussels', null, array['escabeche']),
  ('Patagonia Provisions', 'Smoked Mussels', 'mussels', null, array['smoked']),
  ('Matiz', 'Sardines in Olive Oil', 'sardines', null, array['olive oil']),
  ('Matiz', 'Mussels in Escabeche', 'mussels', null, array['escabeche']),
  ('Matiz', 'Octopus in Olive Oil', 'octopus', null, array['olive oil']),
  ('Conservas de Cambados', 'Cockles in Brine', 'cockles', null, array['brine']),
  ('Conservas de Cambados', 'Razor Clams in Brine', 'clams', 'razor', array['brine']),
  ('Conservas de Cambados', 'Sardines in Olive Oil', 'sardines', null, array['olive oil']),
  ('Nuri', 'Sardines in Olive Oil', 'sardines', null, array['olive oil']),
  ('Nuri', 'Spiced Sardines in Olive Oil', 'sardines', null, array['spicy', 'olive oil']),
  ('Minerva', 'Mackerel Fillets in Olive Oil', 'mackerel', null, array['olive oil']),
  ('Minerva', 'Sardines in Tomato Sauce', 'sardines', null, array['tomato sauce']),
  ('Ramón Peña', 'Small Sardines in Olive Oil', 'sardines', null, array['olive oil']),
  ('Ramón Peña', 'Cockles in Brine', 'cockles', null, array['brine']),
  ('King Oscar', 'Brisling Sardines in Extra Virgin Olive Oil', 'sardines', 'brisling', array['olive oil']),
  ('King Oscar', 'Mackerel in Tomato Sauce', 'mackerel', null, array['tomato sauce']),
  ('Season', 'Skinless & Boneless Sardines in Olive Oil', 'sardines', null, array['olive oil']),
  ('Wild Planet', 'Wild Albacore Tuna', 'tuna', 'albacore', array['water']),
  ('Wild Planet', 'Wild Sardines in Extra Virgin Olive Oil', 'sardines', null, array['olive oil']),
  ('Crown Prince', 'Smoked Oysters in Olive Oil', 'oysters', null, array['smoked', 'olive oil']),
  ('Cole''s', 'Smoked Rainbow Trout', 'trout', 'rainbow', array['olive oil', 'smoked']),
  ('Cole''s', 'Wild Sardines in Olive Oil', 'sardines', null, array['olive oil']),
  ('Scout', 'PEI Mussels in Wine', 'mussels', null, array['other']),
  ('Scout', 'Wild Atlantic Lobster', 'other', null, array['other']),
  ('Tonnino', 'Yellowfin Tuna Fillets in Olive Oil', 'tuna', 'yellowfin', array['olive oil']),
  ('Ati Manel', 'Sardines in Olive Oil', 'sardines', null, array['olive oil']),
  ('Espinaler', 'Cockles', 'cockles', null, array['brine']),
  ('Espinaler', 'Mussels in Pickled Sauce', 'mussels', null, array['escabeche'])
) as p (brand, name, species, subspecies, packings)
join public.brands b on lower(b.name) = lower(p.brand)
where not exists (
  select 1 from public.products x where x.brand_id = b.id and lower(x.name) = lower(p.name)
);

-- Tins added from photos of the packaging (December 2026), with sizes and barcodes where the box
-- shows them. A barcode that another tin already has (e.g. linked from a scan) is left off.
insert into public.products (brand_id, name, species, subspecies, packings, size_g, barcode)
select b.id, p.name, p.species, p.subspecies, p.packings, p.size_g,
       case when exists (select 1 from public.products x where x.barcode in (p.barcode, '0' || p.barcode))
            then null else p.barcode end
from (values
  ('Henry & Lisa''s', 'Wild Sardines in Spring Water', 'sardines', null, array['water'], 120, '812410000590'),
  ('Ekone', 'Smoked Oysters Original', 'oysters', 'pacific', array['smoked', 'sunflower oil'], 85, '747094200014'),
  ('Da Morgada', 'Stuffed Calamari', 'squid', null, array['sunflower oil'], 120, '5606286416129'),
  ('Matiz', 'Giant Calamari with White Beans & Paprika', 'squid', null, array['other'], 115, '832924005348'),
  ('Callipo', 'Light Tuna in Olive Oil', 'tuna', null, array['olive oil'], 160, null) -- size estimated from a photo; the tin doesn't say
) as p (brand, name, species, subspecies, packings, size_g, barcode)
join public.brands b on lower(b.name) = lower(p.brand)
where not exists (
  select 1 from public.products x where x.brand_id = b.id and lower(x.name) = lower(p.name)
);

-- Sizes and barcodes for tins that are already in the catalog without them (including the
-- Patagonia Provisions mussels, sold as "Lemon Herb Mussels"). Only fills in what's missing.
update public.products x
   set size_g = coalesce(x.size_g, v.size_g),
       barcode = coalesce(x.barcode, case
         when exists (select 1 from public.products y where y.barcode in (v.barcode, '0' || v.barcode)) then null
         else v.barcode end)
  from (values
    ('Patagonia Provisions', 'Mussels in Lemon Herb Olive Oil', 120, '810981021150'),
    ('Henry & Lisa''s', 'Wild Sardines in Spring Water', 120, '812410000590'),
    ('Callipo', 'Light Tuna in Olive Oil', 160, null)
  ) as v (brand, name, size_g, barcode)
  join public.brands b on lower(b.name) = lower(v.brand)
 where x.brand_id = b.id and lower(x.name) = lower(v.name)
   and ((x.size_g is null and v.size_g is not null) or (x.barcode is null and v.barcode is not null));

-- Ekone's box says Pacific oysters in sunflower oil. Corrects the row as first added (kind unknown,
-- packed in smoked only), and leaves it alone if it has been edited since.
update public.products x
   set subspecies = 'pacific', packings = array['smoked', 'sunflower oil']
  from public.brands b
 where b.id = x.brand_id and lower(b.name) = 'ekone' and lower(x.name) = 'smoked oysters original'
   and x.subspecies is null and x.packings = array['smoked'];
