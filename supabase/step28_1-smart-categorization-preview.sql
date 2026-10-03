-- Mil Abbr Tools — Step 28.1
-- Smart categorization preview + improved deterministic rules.
--
-- IMPORTANT:
--   * Preview writes NOTHING.
--   * Apply re-evaluates only uncategorised rows and previous AUTO categories.
--   * Existing MANUAL categories are preserved.
--   * Full Form / Abbreviation / aliases / search_terms are never changed.

begin;

create or replace function public.milabbr_suggest_category(
  p_full_form text,
  p_abbreviation text,
  p_aliases text[],
  p_search_terms text[]
)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_full text := lower(btrim(coalesce(p_full_form, '')));
  v_text text := lower(
    concat_ws(
      ' ',
      coalesce(p_full_form, ''),
      coalesce(p_abbreviation, ''),
      array_to_string(coalesce(p_aliases, '{}'), ' '),
      array_to_string(coalesce(p_search_terms, '{}'), ' ')
    )
  );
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
  if v_full = '' then
    return jsonb_build_object(
      'category', 'Other / Review Required',
      'confidence', 10,
      'reason', 'Full Form is empty'
    );
  end if;

  if v_full = any(v_countries) then
    return jsonb_build_object(
      'category', 'Geography / Country',
      'confidence', 99,
      'reason', 'Exact country name'
    );
  end if;

  if v_text ~* '\m(training|under training|school|institute|academy|college|course|syllabus|instructor|instructional|exercise|drill|training centre|training center)\M' then
    return jsonb_build_object('category','Training','confidence',95,'reason','Training / education terminology');
  elsif v_text ~* '\m(medical|medicine|hospital|surgical|surgery|dental|dentist|ambulance|health|nursing|patient|casualty|medevac|intensive care|pharmacy|veterinary|clinic|doctor|blood)\M' then
    return jsonb_build_object('category','Medical','confidence',96,'reason','Medical / health terminology');
  elsif v_text ~* '\m(signal|signals|communication|communications|radio|frequency|telecommunication|telegraph|telephone|network|satellite|switchboard|message centre|message center|information technology|data link|transmission|receiver|transmitter|antenna|crypt|cipher|broadcast|channel|circuit|radar|beacon)\M' then
    return jsonb_build_object('category','Signals & Communication','confidence',95,'reason','Signals / communication terminology');
  elsif v_text ~* '\m(artillery|howitzer|mortar|battery|gunner|gunnery|gun position|gun area|fire support|forward observation|observation post|fire direction|field gun)\M' then
    return jsonb_build_object('category','Artillery','confidence',95,'reason','Artillery terminology');
  elsif v_text ~* '\m(engineer|engineering|bridge|bridging|demolition|minefield|construction|construct|field works|works service|plant operator|pioneer|carpenter|fortification)\M' then
    return jsonb_build_object('category','Engineers','confidence',94,'reason','Engineer / field-works terminology');
  elsif v_text ~* '\m(weapon|weapons|ammunition|ammo|missile|rocket|grenade|rifle|pistol|machine gun|bomb|bombing|warhead|explosive|munition|small arms|anti-tank|anti tank|armament|cartridge|armour piercing|armor piercing|cbrn)\M'
     or v_text ~* 'chemical,?[[:space:]]+biological,?[[:space:]]+radiological' then
    return jsonb_build_object('category','Weapons & Ammunition','confidence',94,'reason','Weapon / ammunition terminology');
  elsif v_text ~* '\m(intelligence|surveillance|reconnaissance|target acquisition|electronic warfare|battlefield intelligence|intrep|intsum|ipb|counter-intelligence|counter intelligence|counterintelligence|early warning)\M' then
    return jsonb_build_object('category','Intelligence','confidence',94,'reason','Intelligence / surveillance terminology');
  elsif v_text ~* '\m(logistic|logistics|supply|transport|stores|store|depot|ration|fuel|petrol|oil|lubricant|messing|distribution|delivery|warehouse|procurement|supply point|backload|loading point|bulk breaking|butchery)\M' then
    return jsonb_build_object('category','Logistics','confidence',93,'reason','Logistics / supply terminology');
  elsif v_text ~* '\m(maintenance|repair|equipment|workshop|serviceability|mechanical|electrical|vehicle|recovery|spare parts|technical inspection|computer|machine tools|calibrate|calibration|binocular)\M' then
    return jsonb_build_object('category','Equipment & Maintenance','confidence',92,'reason','Equipment / maintenance terminology');
  elsif v_text ~* '\m(naval|navy|ship|submarine|sailor|seaman|fleet|torpedo|hydrograph|dockyard|maritime|minesweeper|frigate|corvette|destroyer|coast guard|boatswain|diver|diving|beachhead|amphibious)\M' then
    return jsonb_build_object('category','Naval','confidence',96,'reason','Naval / maritime terminology');
  elsif v_text ~* '\m(air force|aircraft|aviation|flight|flying|pilot|helicopter|aerodrome|runway|air traffic|airfield|squadron|aircrew|aero|airborne|airspace|air control|air raid|air liaison|air refuelling|air refueling|airhead|bomber|close air support|carrier controlled approach|altitude)\M' then
    return jsonb_build_object('category','Aviation / Air Force','confidence',96,'reason','Aviation / Air Force terminology');
  elsif v_text ~* '\m(report|document|memorandum|memo|letter|instruction|manual|publication|catalogue|catalog|summary|return|form|note|directive|order|proceedings|minutes|record|amendment|annex|appendix|bibliography|circular|statement|evidence|review|inquiry|enquiry|correspondence)\M' then
    return jsonb_build_object('category','Documents & Reports','confidence',91,'reason','Document / report terminology');
  elsif v_text ~* '\m(date|time|day|daily|week|weekly|month|monthly|year|yearly|annual|annually|hour|minute|second|quarterly|calendar)\M' then
    return jsonb_build_object('category','Date / Time','confidence',91,'reason','Date / time terminology');
  elsif v_text ~* '\m(command|commander|commanding|commandant|director|chief|officer commanding|staff officer|adjutant|quartermaster|appointment|appoint|secretary general|inspector general|aid-de-camp|liaison officer|authority)\M' then
    return jsonb_build_object('category','Command & Appointment','confidence',92,'reason','Command / appointment terminology');
  elsif v_text ~* '\m(formation|division|brigade|battalion|regiment|company|platoon|section|unit|headquarters|hq company|hq coy|corps|detachment|wing|base|infantry|cavalry|commando|armed services|border guard|team)\M' then
    return jsonb_build_object('category','Formation & Unit','confidence',91,'reason','Formation / unit terminology');
  elsif v_text ~* '\m(personnel|manpower|recruit|recruitment|promotion|posting|transfer|leave|welfare|discipline|strength|establishment|seniority|career|absent|attendance|cadet)\M' then
    return jsonb_build_object('category','Personnel','confidence',90,'reason','Personnel / manpower terminology');
  elsif v_text ~* '\m(administration|administrative|administer|finance|financial|account|accounts|pay|budget|audit|secretariat|office management|allowance|allotment|allocate|application|authorize|authorise|barrack|cantonment|conference|cooperation|correspondence)\M' then
    return jsonb_build_object('category','Administration','confidence',89,'reason','Administration / finance terminology');
  elsif v_text ~* '\m(operation|operations|battle|battlefield|combat|attack|assault|mission|tactical|strategy|strategic|warfare|defence|defense|advance|withdrawal|deployment|area of operation|line of advance|action|approach|area of interest|avenue of approach|assembly area|capture|camouflage|concealment|concentration area|contingency|control zone|boundary|clearance|countermeasure|canalize|channelize|auxiliary effort)\M' then
    return jsonb_build_object('category','Operations','confidence',90,'reason','Operational / tactical terminology');
  elsif v_text ~* '\m(country|province|district|river|sea|ocean|island|mountain|territory|geographical|geographic|hill tracts|map|coordinate grid|bearing|azimuth|mean sea level)\M' then
    return jsonb_build_object('category','Geography / Country','confidence',90,'reason','Geography terminology');
  elsif v_full ~ '[a-z]' then
    return jsonb_build_object(
      'category', 'General Military Terms',
      'confidence', 72,
      'reason', 'General MBBL military-writing terminology'
    );
  end if;

  return jsonb_build_object(
    'category', 'Other / Review Required',
    'confidence', 25,
    'reason', 'No deterministic rule matched'
  );
end;
$$;

create or replace function public.preview_auto_categorize_milabbr_all()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rec record;
  suggestion jsonb;
  category_name text;
  confidence integer;
  distribution jsonb := '{}'::jsonb;
  current_count integer;
  eligible_count integer := 0;
  manual_count integer := 0;
  review_count integer := 0;
  low_confidence_count integer := 0;
begin
  if not public.is_milabbr_admin() then
    raise exception 'Not authorised to preview Mil Abbr categorization';
  end if;

  select count(*)
    into manual_count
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
    eligible_count := eligible_count + 1;

    suggestion := public.milabbr_suggest_category(
      rec.full_form,
      rec.abbreviation,
      rec.aliases,
      rec.search_terms
    );

    category_name := suggestion ->> 'category';
    confidence := coalesce((suggestion ->> 'confidence')::integer, 0);

    current_count := coalesce((distribution ->> category_name)::integer, 0);
    distribution := jsonb_set(
      distribution,
      array[category_name],
      to_jsonb(current_count + 1),
      true
    );

    if category_name = 'Other / Review Required' then
      review_count := review_count + 1;
    end if;

    if confidence < 70 then
      low_confidence_count := low_confidence_count + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'eligible', eligible_count,
    'manual_preserved', manual_count,
    'review_required', review_count,
    'low_confidence', low_confidence_count,
    'distribution', distribution
  );
end;
$$;

create or replace function public.auto_categorize_milabbr_all()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rec record;
  suggestion jsonb;
  category_name text;
  confidence smallint;
  category_id_value bigint;
  processed_count integer := 0;
  auto_count integer := 0;
  review_count integer := 0;
  manual_count integer := 0;
begin
  if not public.is_milabbr_admin() then
    raise exception 'Not authorised to auto-categorize Mil Abbr data';
  end if;

  select count(*)
    into manual_count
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
    processed_count := processed_count + 1;

    suggestion := public.milabbr_suggest_category(
      rec.full_form,
      rec.abbreviation,
      rec.aliases,
      rec.search_terms
    );

    category_name := suggestion ->> 'category';
    confidence := coalesce((suggestion ->> 'confidence')::smallint, 0);

    select id
      into category_id_value
    from public.categories
    where name = category_name
    limit 1;

    if category_id_value is null then
      raise exception 'Required category missing: %', category_name;
    end if;

    update public.abbreviations
    set category_id = category_id_value,
        category_source = 'auto',
        category_confidence = confidence,
        updated_by = auth.uid()
    where id = rec.id;

    if category_name = 'Other / Review Required' then
      review_count := review_count + 1;
    else
      auto_count := auto_count + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'processed', processed_count,
    'auto_categorized', auto_count,
    'review_required', review_count,
    'manual_preserved', manual_count
  );
end;
$$;

revoke all on function public.preview_auto_categorize_milabbr_all() from public;
revoke all on function public.auto_categorize_milabbr_all() from public;

grant execute on function public.preview_auto_categorize_milabbr_all() to authenticated;
grant execute on function public.auto_categorize_milabbr_all() to authenticated;

commit;

-- Safe verification: this only previews; it writes nothing.
select public.preview_auto_categorize_milabbr_all();
