export const STANDARD_ADMIN_CATEGORIES = [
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
  'Other / Review Required',
] as const

export type CategorySuggestion = {
  name: (typeof STANDARD_ADMIN_CATEGORIES)[number]
  confidence: number
  reason: string
}

const countryNames = new Set(
  [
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
    'venezuela','vietnam','yemen','zambia','zimbabwe',
  ],
)

type Rule = {
  name: CategorySuggestion['name']
  confidence: number
  reason: string
  re: RegExp
}

// Priority is deliberate: distinctive subject areas run before broad buckets.
const rules: Rule[] = [
  {
    name: 'Training',
    confidence: 95,
    reason: 'Training / education terminology',
    re: /\b(training|under training|school|institute|academy|college|course|syllabus|instructor|instructional|exercise|drill|training centre|training center)\b/i,
  },
  {
    name: 'Medical',
    confidence: 96,
    reason: 'Medical / health terminology',
    re: /\b(medical|medicine|hospital|surgical|surgery|dental|dentist|ambulance|health|nursing|patient|casualty|medevac|intensive care|pharmacy|veterinary|clinic|doctor|blood)\b/i,
  },
  {
    name: 'Signals & Communication',
    confidence: 95,
    reason: 'Signals / communication terminology',
    re: /\b(signal|signals|communication|communications|radio|frequency|telecommunication|telegraph|telephone|network|satellite|switchboard|message centre|message center|information technology|data link|transmission|receiver|transmitter|antenna|crypt|cipher|broadcast|channel|circuit|radar|beacon)\b/i,
  },
  {
    name: 'Artillery',
    confidence: 95,
    reason: 'Artillery terminology',
    re: /\b(artillery|howitzer|mortar|battery|gunner|gunnery|gun position|gun area|fire support|forward observation|observation post|fire direction|field gun)\b/i,
  },
  {
    name: 'Engineers',
    confidence: 94,
    reason: 'Engineer / field-works terminology',
    re: /\b(engineer|engineering|bridge|bridging|demolition|minefield|construction|construct|field works|works service|plant operator|pioneer|carpenter|fortification)\b/i,
  },
  {
    name: 'Weapons & Ammunition',
    confidence: 94,
    reason: 'Weapon / ammunition terminology',
    re: /\b(weapon|weapons|ammunition|ammo|missile|rocket|grenade|rifle|pistol|machine gun|bomb|bombing|warhead|explosive|munition|small arms|anti[- ]tank|armament|cartridge|armour piercing|armor piercing|cbrn|chemical,? biological,? radiological)\b/i,
  },
  {
    name: 'Intelligence',
    confidence: 94,
    reason: 'Intelligence / surveillance terminology',
    re: /\b(intelligence|surveillance|reconnaissance|target acquisition|electronic warfare|battlefield intelligence|intrep|intsum|ipb|counter[- ]?intelligence|early warning)\b/i,
  },
  {
    name: 'Logistics',
    confidence: 93,
    reason: 'Logistics / supply terminology',
    re: /\b(logistic|logistics|supply|transport|stores|store|depot|ration|fuel|petrol|oil|lubricant|messing|distribution|delivery|warehouse|procurement|supply point|backload|loading point|bulk breaking|butchery)\b/i,
  },
  {
    name: 'Equipment & Maintenance',
    confidence: 92,
    reason: 'Equipment / maintenance terminology',
    re: /\b(maintenance|repair|equipment|workshop|serviceability|mechanical|electrical|vehicle|recovery|spare parts|technical inspection|computer|machine tools|calibrate|calibration|binocular)\b/i,
  },
  {
    name: 'Naval',
    confidence: 96,
    reason: 'Naval / maritime terminology',
    re: /\b(naval|navy|ship|submarine|sailor|seaman|fleet|torpedo|hydrograph|dockyard|maritime|minesweeper|frigate|corvette|destroyer|coast guard|boatswain|diver|diving|beachhead|amphibious)\b/i,
  },
  {
    name: 'Aviation / Air Force',
    confidence: 96,
    reason: 'Aviation / Air Force terminology',
    re: /(?:\b(air force|aircraft|aviation|flight|flying|pilot|helicopter|aerodrome|runway|air traffic|airfield|squadron|aircrew|aero|airborne|airspace|air control|air raid|air liaison|air refuelling|air refueling|airhead|bomber|close air support|carrier controlled approach|altitude|short take[- ]?off and landing|vertical take[- ]?off and landing|stol|vtol)\b|s\/vtol|v\/stol)/i,
  },
  {
    name: 'Documents & Reports',
    confidence: 91,
    reason: 'Document / report terminology',
    re: /\b(report|document|memorandum|memo|letter|instruction|manual|publication|catalogue|catalog|summary|return|form|note|directive|order|proceedings|minutes|record|amendment|annex|appendix|bibliography|circular|statement|evidence|review|inquiry|enquiry|correspondence)\b/i,
  },
  {
    name: 'Date / Time',
    confidence: 91,
    reason: 'Date / time terminology',
    re: /\b(date|time|day|daily|week|weekly|month|monthly|year|yearly|annual|annually|hour|minute|second|quarterly|calendar)\b/i,
  },
  {
    name: 'Command & Appointment',
    confidence: 92,
    reason: 'Command / appointment terminology',
    re: /\b(command|commander|commanding|commandant|director|chief|officer commanding|staff officer|adjutant|quartermaster|appointment|appoint|secretary general|inspector general|aid-de-camp|liaison officer|authority)\b/i,
  },
  {
    name: 'Formation & Unit',
    confidence: 91,
    reason: 'Formation / unit terminology',
    re: /\b(formation|division|brigade|battalion|regiment|company|platoon|section|unit|headquarters|hq company|hq coy|corps|detachment|wing|base|infantry|cavalry|commando|armed services|border guard|team)\b/i,
  },
  {
    name: 'Personnel',
    confidence: 90,
    reason: 'Personnel / manpower terminology',
    re: /\b(personnel|manpower|recruit|recruitment|promotion|posting|transfer|leave|welfare|discipline|strength|establishment|seniority|career|absent|attendance|cadet)\b/i,
  },
  {
    name: 'Administration',
    confidence: 89,
    reason: 'Administration / finance terminology',
    re: /\b(administration|administrative|administer|finance|financial|account|accounts|pay|budget|audit|secretariat|office management|allowance|allotment|allocate|application|authorize|authorise|barrack|cantonment|conference|cooperation|correspondence)\b/i,
  },
  {
    name: 'Operations',
    confidence: 90,
    reason: 'Operational / tactical terminology',
    re: /\b(operation|operations|battle|battlefield|combat|attack|assault|mission|tactical|strategy|strategic|warfare|defence|defense|advance|withdrawal|deployment|area of operation|line of advance|action|approach|area of interest|avenue of approach|assembly area|capture|camouflage|concealment|concentration area|contingency|control zone|boundary|clearance|countermeasure|canalize|channelize|auxiliary effort)\b/i,
  },
  {
    name: 'Geography / Country',
    confidence: 90,
    reason: 'Geography terminology',
    re: /\b(country|province|district|river|sea|ocean|island|mountain|territory|geographical|geographic|hill tracts|map|coordinate grid|bearing|azimuth|mean sea level)\b/i,
  },
]

export function suggestCategory(
  fullForm: string,
  abbreviation = '',
  aliases: string[] = [],
): CategorySuggestion {
  const full = fullForm.trim().toLowerCase()

  if (!full) {
    return {
      name: 'Other / Review Required',
      confidence: 10,
      reason: 'Full Form is empty',
    }
  }

  if (countryNames.has(full)) {
    return {
      name: 'Geography / Country',
      confidence: 99,
      reason: 'Exact country name',
    }
  }

  const text = [fullForm, abbreviation, ...aliases].filter(Boolean).join(' ')

  for (const rule of rules) {
    if (rule.re.test(text)) {
      return {
        name: rule.name,
        confidence: rule.confidence,
        reason: rule.reason,
      }
    }
  }

  // The source database contains many standard MBBL writing abbreviations such
  // as verbs, adjectives and common military-writing vocabulary. Those are
  // valid "General Military Terms", not data errors.
  if (/[A-Za-z]/.test(fullForm)) {
    return {
      name: 'General Military Terms',
      confidence: 72,
      reason: 'General MBBL military-writing terminology',
    }
  }

  return {
    name: 'Other / Review Required',
    confidence: 25,
    reason: 'No deterministic rule matched',
  }
}
