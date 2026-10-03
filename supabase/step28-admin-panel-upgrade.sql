-- Mil Abbr Tools — Step 28
-- Admin panel: deterministic auto-categorization, category provenance,
-- A-Z sorting support, and archived database release snapshots.
--
-- Safe design:
--   * Existing manually assigned categories are preserved.
--   * Auto-categorization changes ONLY category metadata.
--   * Full Form / Abbreviation / aliases / search_terms are never rewritten.
--   * Legacy release rows remain valid; they simply have snapshot_available=false.

begin;

alter table public.abbreviations
  add column if not exists category_source text not null default 'manual';

alter table public.abbreviations
  add column if not exists category_confidence smallint;

alter table public.database_releases
  add column if not exists snapshot jsonb;

alter table public.database_releases
  add column if not exists snapshot_available boolean not null default false;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'abbreviations_category_source_check'
  ) then
    alter table public.abbreviations
      add constraint abbreviations_category_source_check
      check (category_source in ('manual', 'auto'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'abbreviations_category_confidence_check'
  ) then
    alter table public.abbreviations
      add constraint abbreviations_category_confidence_check
      check (category_confidence is null or category_confidence between 0 and 100);
  end if;
end
$$;

-- Existing assigned categories are treated as manual so bulk automation never
-- overwrites them.
update public.abbreviations
set category_source = 'manual',
    category_confidence = null
where category_id is not null
  and coalesce(category_source, 'manual') <> 'auto';

insert into public.categories (name, description, active, sort_order)
values
  ('Command & Appointment', 'Command, staff appointment and appointment-related terms.', true, 10),
  ('Formation & Unit', 'Formations, units, sub-units and headquarters.', true, 20),
  ('Operations', 'Operational, tactical, combat and mission terminology.', true, 30),
  ('Intelligence', 'Intelligence, surveillance, reconnaissance and EW terminology.', true, 40),
  ('Training', 'Training, courses, schools, institutes, exercises and instruction.', true, 50),
  ('Administration', 'Administration, finance, accounts and office-management terms.', true, 60),
  ('Personnel', 'Personnel, manpower, posting, promotion, leave and welfare terms.', true, 70),
  ('Logistics', 'Supply, transport, stores, fuel, ration and logistics terminology.', true, 80),
  ('Signals & Communication', 'Signals, communications, radio, network and information-technology terms.', true, 90),
  ('Weapons & Ammunition', 'Weapons, ammunition, missiles, explosives and munitions.', true, 100),
  ('Equipment & Maintenance', 'Equipment, vehicles, workshops, maintenance and repair terms.', true, 110),
  ('Artillery', 'Artillery-specific terminology.', true, 120),
  ('Engineers', 'Engineer, construction, bridging, demolition and field-works terms.', true, 130),
  ('Medical', 'Medical, dental, hospital, casualty and health terminology.', true, 140),
  ('Aviation / Air Force', 'Aviation and Air Force terminology.', true, 150),
  ('Naval', 'Naval and maritime terminology.', true, 160),
  ('Geography / Country', 'Countries and geographical terminology.', true, 170),
  ('Documents & Reports', 'Reports, orders, letters, manuals, publications and documents.', true, 180),
  ('Date / Time', 'Date, time and calendar terminology.', true, 190),
  ('General Military Terms', 'General military terminology not covered by a more specific category.', true, 200),
  ('Other / Review Required', 'Low-confidence records requiring human review.', true, 999)
on conflict (name) do nothing;

create or replace function public.auto_categorize_milabbr_all()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rec record;
  v_text text;
  v_full text;
  v_category_name text;
  v_category_id bigint;
  v_confidence smallint;
  v_processed integer := 0;
  v_auto integer := 0;
  v_review integer := 0;
  v_manual_preserved integer := 0;
  v_countries text[] := array[
    'afghanistan','albania','algeria','andorra','angola','antigua and barbuda',
    'argentina','armenia','australia','austria','azerbaijan','bahamas','bahrain',
    'bangladesh','barbados','belarus','belgium','belize','benin','bhutan','bolivia',
    'bosnia and herzegovina','botswana','brazil','brunei','bulgaria','burkina faso',
    'burundi','cabo verde','cambodia','cameroon','canada','central african republic',
    'chad','chile','china','colombia','comoros','congo','costa rica','croatia','cuba',
    'cyprus','czechia','denmark','djibouti','dominica','dominican republic','ecuador',
    'egypt','el salvador','equatorial guinea','eritrea','estonia','eswatini','ethiopia',
    'fiji','finland','france','gabon','gambia','georgia','germany','ghana','greece',
    'grenada','guatemala','guinea','guinea-bissau','guyana','haiti','honduras','hungary',
    'iceland','india','indonesia','iran','iraq','ireland','israel','italy','ivory coast',
    'jamaica','japan','jordan','kazakhstan','kenya','kiribati','kuwait','kyrgyzstan',
    'laos','latvia','lebanon','lesotho','liberia','libya','liechtenstein','lithuania',
    'luxembourg','madagascar','malawi','malaysia','maldives','mali','malta','marshall islands',
    'mauritania','mauritius','mexico','micronesia','moldova','monaco','mongolia','montenegro',
    'morocco','mozambique','myanmar','namibia','nauru','nepal','netherlands','new zealand',
    'nicaragua','niger','nigeria','north korea','north macedonia','norway','oman','pakistan',
    'palau','palestine','panama','papua new guinea','paraguay','peru','philippines','poland',
    'portugal','qatar','romania','russia','rwanda','saint kitts and nevis','saint lucia',
    'saint vincent and the grenadines','samoa','san marino','sao tome and principe',
    'saudi arabia','senegal','serbia','seychelles','sierra leone','singapore','slovakia',
    'slovenia','solomon islands','somalia','south africa','south korea','south sudan','spain',
    'sri lanka','sudan','suriname','sweden','switzerland','syria','taiwan','tajikistan',
    'tanzania','thailand','timor-leste','togo','tonga','trinidad and tobago','tunisia',
    'turkey','turkmenistan','tuvalu','uganda','ukraine','united arab emirates',
    'united kingdom','united states','uruguay','uzbekistan','vanuatu','vatican city',
    'venezuela','vietnam','yemen','zambia','zimbabwe'
  ];
begin
  if not public.is_milabbr_admin() then
    raise exception 'Not authorised to auto-categorize Mil Abbr data';
  end if;

  select count(*)
    into v_manual_preserved
  from public.abbreviations
  where category_id is not null
    and coalesce(category_source, 'manual') = 'manual';

  for rec in
    select
      id,
      full_form,
      abbreviation,
      coalesce(aliases, '{}') as aliases,
      coalesce(search_terms, '{}') as search_terms
    from public.abbreviations
    where category_id is null
       or category_source = 'auto'
    order by id
  loop
    v_processed := v_processed + 1;
    v_full := lower(btrim(coalesce(rec.full_form, '')));
    v_text := lower(
      concat_ws(
        ' ',
        rec.full_form,
        rec.abbreviation,
        array_to_string(rec.aliases, ' '),
        array_to_string(rec.search_terms, ' ')
      )
    );

    if v_full = any(v_countries) then
      v_category_name := 'Geography / Country';
      v_confidence := 99;
    elsif v_text ~ '\m(country|province|district|river|sea|ocean|island|mountain|territory|geographical|geographic)\M' then
      v_category_name := 'Geography / Country';
      v_confidence := 90;
    elsif v_text ~ '\m(naval|navy|ship|submarine|sailor|seaman|fleet|torpedo|hydrograph|dockyard|maritime|minesweeper|frigate|corvette|destroyer)\M' then
      v_category_name := 'Naval';
      v_confidence := 96;
    elsif v_text ~ '\m(air force|aircraft|aviation|flight|flying|pilot|helicopter|aerodrome|runway|air traffic|airfield|squadron|aircrew|aero)\M' then
      v_category_name := 'Aviation / Air Force';
      v_confidence := 96;
    elsif v_text ~ '\m(medical|medicine|hospital|surgical|dental|dentist|ambulance|health|nursing|patient|casualty|medevac|intensive care|pharmacy|veterinary)\M' then
      v_category_name := 'Medical';
      v_confidence := 96;
    elsif v_text ~ '\m(signal|signals|communication|communications|radio|frequency|telecommunication|network|satellite|switchboard|message centre|message center|information technology|data link|transmission|receiver|transmitter|antenna|crypt|cipher)\M' then
      v_category_name := 'Signals & Communication';
      v_confidence := 95;
    elsif v_text ~ '\m(artillery|howitzer|gun position|gun area|battery commander|field artillery|air defence artillery|fire support|forward observation|observation post)\M' then
      v_category_name := 'Artillery';
      v_confidence := 95;
    elsif v_text ~ '\m(engineer|engineering|bridge|bridging|demolition|minefield|construction|field works|works service|plant operator|pioneer)\M' then
      v_category_name := 'Engineers';
      v_confidence := 94;
    elsif v_text ~ '\m(weapon|weapons|ammunition|ammo|missile|rocket|grenade|rifle|pistol|machine gun|bomb|warhead|explosive|munition|small arms|anti-tank|anti tank)\M' then
      v_category_name := 'Weapons & Ammunition';
      v_confidence := 94;
    elsif v_text ~ '\m(intelligence|surveillance|reconnaissance|target acquisition|electronic warfare|battlefield intelligence|intrep|intsum|ipb|counter intelligence|counterintelligence)\M' then
      v_category_name := 'Intelligence';
      v_confidence := 94;
    elsif v_text ~ '\m(training|school|institute|academy|college|course|syllabus|instructor|instructional|exercise|drill|trainee|under training)\M' then
      v_category_name := 'Training';
      v_confidence := 93;
    elsif v_text ~ '\m(logistic|logistics|supply|transport|stores|store depot|depot|ration|fuel|petrol|oil|lubricant|messing|distribution|delivery|warehouse|procurement|supply point)\M' then
      v_category_name := 'Logistics';
      v_confidence := 93;
    elsif v_text ~ '\m(maintenance|repair|equipment|workshop|serviceability|mechanical|electrical|vehicle|recovery|spare parts|technical inspection|inspection equipment)\M' then
      v_category_name := 'Equipment & Maintenance';
      v_confidence := 92;
    elsif v_text ~ '\m(report|document|memorandum|memo|letter|instruction|manual|publication|catalogue|catalog|summary|return|form|note|directive|order|proceedings|minutes|record)\M' then
      v_category_name := 'Documents & Reports';
      v_confidence := 91;
    elsif v_text ~ '\m(date|time|day|daily|week|weekly|month|monthly|year|yearly|annual|annually|hour|minute|second|quarterly|calendar)\M' then
      v_category_name := 'Date / Time';
      v_confidence := 91;
    elsif v_text ~ '\m(commander|commanding|commandant|director|chief|officer commanding|staff officer|adjutant|quartermaster|appointment|secretary general|inspector general)\M' then
      v_category_name := 'Command & Appointment';
      v_confidence := 92;
    elsif v_text ~ '\m(formation|division|brigade|battalion|regiment|company|platoon|section|unit|headquarters|hq company|hq coy|corps|detachment|wing|base)\M' then
      v_category_name := 'Formation & Unit';
      v_confidence := 91;
    elsif v_text ~ '\m(personnel|manpower|recruit|recruitment|promotion|posting|transfer|leave|welfare|discipline|strength|establishment|seniority|career)\M' then
      v_category_name := 'Personnel';
      v_confidence := 90;
    elsif v_text ~ '\m(administration|administrative|finance|financial|account|accounts|pay|budget|audit|secretariat|civilian staff|office management)\M' then
      v_category_name := 'Administration';
      v_confidence := 89;
    elsif v_text ~ '\m(operation|operations|battle|combat|attack|assault|mission|tactical|strategy|strategic|warfare|defence|defense|advance|withdrawal|deployment|area of operation|line of advance)\M' then
      v_category_name := 'Operations';
      v_confidence := 90;
    elsif v_text ~ '\m(military|army|armed forces|service|field|troop|force|security|peacekeeping|defence|defense|combat)\M' then
      v_category_name := 'General Military Terms';
      v_confidence := 75;
    else
      v_category_name := 'Other / Review Required';
      v_confidence := 25;
    end if;

    select id
      into v_category_id
    from public.categories
    where name = v_category_name
    limit 1;

    if v_category_id is null then
      raise exception 'Required category missing: %', v_category_name;
    end if;

    update public.abbreviations
    set category_id = v_category_id,
        category_source = 'auto',
        category_confidence = v_confidence,
        updated_by = auth.uid()
    where id = rec.id;

    if v_category_name = 'Other / Review Required' then
      v_review := v_review + 1;
    else
      v_auto := v_auto + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'processed', v_processed,
    'auto_categorized', v_auto,
    'review_required', v_review,
    'manual_preserved', v_manual_preserved
  );
end;
$$;

revoke all on function public.auto_categorize_milabbr_all() from public;
grant execute on function public.auto_categorize_milabbr_all() to authenticated;

commit;

-- Verification
select
  column_name,
  data_type
from information_schema.columns
where table_schema = 'public'
  and table_name in ('abbreviations', 'database_releases')
  and column_name in (
    'category_source',
    'category_confidence',
    'snapshot',
    'snapshot_available'
  )
order by table_name, column_name;

select
  name,
  sort_order
from public.categories
where name in (
  'Command & Appointment',
  'Formation & Unit',
  'Operations',
  'Intelligence',
  'Training',
  'Administration',
  'Personnel',
  'Logistics',
  'Signals & Communication',
  'Weapons & Ammunition',
  'Equipment & Maintenance',
  'Artillery',
  'Engineers',
  'Medical',
  'Aviation / Air Force',
  'Naval',
  'Geography / Country',
  'Documents & Reports',
  'Date / Time',
  'General Military Terms',
  'Other / Review Required'
)
order by sort_order;
