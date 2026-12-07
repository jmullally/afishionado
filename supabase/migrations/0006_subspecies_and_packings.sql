-- Fish kinds and multi-select "packed in".
--
-- products.subspecies: an optional kind within the fish, e.g. albacore for tuna. The app offers a
--   starter list per fish (SUBSPECIES in src/lib/types.ts).
-- products.packings: everything a tin is packed in, e.g. {olive oil, tomato sauce, spicy}.
--
-- Safe to run before the app code that uses it goes live: the old single `packing` column stays,
-- and a trigger keeps it equal to the first entry of `packings` (and fills `packings` when only
-- `packing` is written), so the current app keeps working either way. Run this, then merge.
-- `packing` can be dropped in a later migration once nothing reads it.

-- Columns -----------------------------------------------------------------

alter table public.products add column if not exists subspecies text;
alter table public.products add column if not exists packings text[] not null default '{}';

create index if not exists products_species_subspecies_idx on public.products (species, subspecies);
create index if not exists products_packings_idx on public.products using gin (packings);

-- Move every existing single value across; nothing is dropped. ------------

update public.products
   set packings = array[packing]
 where packing is not null
   and cardinality(packings) = 0;

-- Keep `packing` and `packings` in step. ----------------------------------

create or replace function public.sync_product_packing()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.packings := coalesce(new.packings, '{}');
  if tg_op = 'UPDATE' then
    if new.packings is distinct from old.packings then
      new.packing := new.packings[1];
    elsif new.packing is distinct from old.packing then
      new.packings := case when new.packing is null then '{}'::text[] else array[new.packing] end;
    end if;
  elsif cardinality(new.packings) = 0 and new.packing is not null then
    new.packings := array[new.packing];
  else
    new.packing := new.packings[1];
  end if;
  return new;
end;
$$;

drop trigger if exists products_sync_packing on public.products;
create trigger products_sync_packing
  before insert or update of packing, packings on public.products
  for each row execute function public.sync_product_packing();

-- Optional: tag tins already in the catalog from their names. ---------------
-- Only fills a kind that is empty and only adds packed-in tags (the existing one stays first), so
-- it never removes anything. Delete this section if you'd rather tag tins by hand.

with kinds (species, subspecies, pattern, ord) as (
  values
    ('tuna', 'albacore', 'albacore|bonito del norte', 1),
    ('tuna', 'yellowfin', 'yellowfin', 2),
    ('tuna', 'skipjack', 'skipjack', 3),
    ('tuna', 'bluefin', 'bluefin', 4),
    ('tuna', 'bigeye', 'bigeye', 5),
    ('tuna', 'tongol', 'tongol', 6),
    ('sardines', 'brisling', 'brisling', 1),
    ('sardines', 'sardinella', 'sardinella', 2),
    ('sardines', 'pacific', '\mpacific\M', 3),
    ('mackerel', 'horse', 'horse mackerel|carapau|jurel', 1),
    ('mackerel', 'king', 'king mackerel', 2),
    ('mackerel', 'spanish', 'spanish mackerel', 3),
    ('mackerel', 'chub', '\mchub\M', 4),
    ('mackerel', 'atlantic', '\matlantic\M', 5),
    ('anchovies', 'white', 'boquerones|white anchov', 1),
    ('anchovies', 'cantabrian', 'cantabri', 2),
    ('anchovies', 'peruvian', 'peruvian', 3),
    ('anchovies', 'argentine', 'argentin', 4),
    ('salmon', 'sockeye', 'sockeye', 1),
    ('salmon', 'coho', 'coho', 2),
    ('salmon', 'king', '\mking\M|chinook', 3),
    ('salmon', 'pink', '\mpink\M', 4),
    ('salmon', 'chum', '\mchum\M', 5),
    ('salmon', 'atlantic', '\matlantic\M', 6),
    ('trout', 'rainbow', 'rainbow', 1),
    ('trout', 'steelhead', 'steelhead', 2),
    ('trout', 'brown', '\mbrown\M', 3),
    ('herring', 'baltic', 'baltic', 1),
    ('herring', 'pacific', '\mpacific\M', 2),
    ('herring', 'atlantic', '\matlantic\M', 3),
    ('mussels', 'green-lipped', 'green.?lipped', 1),
    ('mussels', 'mediterranean', 'mediterranean|galician', 2),
    ('mussels', 'blue', '\mblue\M', 3),
    ('clams', 'razor', 'razor|navaja', 1),
    ('clams', 'manila', 'manila', 2),
    ('clams', 'carpet', '\mcarpet\M', 3),
    ('clams', 'surf', '\msurf\M', 4),
    ('clams', 'baby', '\mbaby\M', 5),
    ('oysters', 'pacific', '\mpacific\M', 1),
    ('oysters', 'eastern', '\meastern\M', 2),
    ('oysters', 'flat', '\mflat\M|belon', 3),
    ('octopus', 'baby', '\mbaby\M', 1),
    ('squid', 'baby', '\mbaby\M|chipiron', 1)
),
matched as (
  select distinct on (p.id) p.id, k.subspecies
  from public.products p
  join kinds k on k.species = p.species and p.name ~* k.pattern
  where p.subspecies is null
  order by p.id, k.ord
)
update public.products p
   set subspecies = m.subspecies
  from matched m
 where m.id = p.id;

with tags (tag, pattern, ord) as (
  values
    ('olive oil', 'olive oil', 1),
    ('sunflower oil', 'sunflower', 2),
    ('tomato sauce', '\mtomato', 3),
    ('escabeche', 'escabeche|pickled', 4),
    ('spicy', '\mspic(y|ed)\M|\mchill?i\M|piri.?piri', 5),
    ('lemon', '\mlemon', 6),
    ('smoked', '\msmoked\M', 7),
    ('brine', '\mbrine\M', 8),
    ('water', '\min water\M|spring water', 9),
    ('ink', '\mink\M', 10)
),
extra as (
  select p.id, array_agg(t.tag order by t.ord) as tags
  from public.products p
  join tags t on p.name ~* t.pattern
  where not (t.tag = any (p.packings))
  group by p.id
)
update public.products p
   set packings = p.packings || e.tags
  from extra e
 where e.id = p.id;
