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
  ('Espinaler', 'Spain')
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
