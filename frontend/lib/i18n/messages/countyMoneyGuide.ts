import type { CountyMoneyGuideStep } from '@/app/learn/county-money-guide/countyMoneyGuideData';
import type { Translation } from '@/lib/i18n/messages';

export const COUNTY_MONEY_GUIDE_MESSAGES = {
  title: { en: 'How your county gets its money', sw: 'Kaunti yako inapataje fedha?', plain: 'How your county gets its money' },
  metadataDescription: {
    en: 'Follow Kenya’s county funding from nationally raised revenue to transfers and local collections.',
    sw: 'Fuatilia ufadhili wa kaunti za Kenya kuanzia mapato ya kitaifa hadi uhamisho wa fedha na mapato ya ndani.',
    plain: 'See how Kenya shares national revenue and how counties raise money locally.',
  },
  progress: { en: 'Step {step} of {total}', sw: 'Hatua ya {step} kati ya {total}', plain: 'Step {step} of {total}' },
  back: { en: 'Back to Learn', sw: 'Rudi kwenye Kujifunza', plain: 'Back to Learn' },
  previous: { en: 'Previous', sw: 'Iliyotangulia', plain: 'Previous' },
  next: { en: 'Next', sw: 'Inayofuata', plain: 'Next' },
  article: { en: 'Read Article {article}', sw: 'Soma Kifungu cha {article}', plain: 'Read Article {article}' },
  loading: { en: 'Reading the latest available figure…', sw: 'Inasoma takwimu ya karibuni inayopatikana…', plain: 'Loading the latest available figure…' },
  loadError: { en: 'The figures could not be loaded.', sw: 'Takwimu hazikuweza kupakiwa.', plain: 'The figures could not be loaded.' },
  retry: { en: 'Try again', sw: 'Jaribu tena', plain: 'Try again' },
  unavailable: {
    en: 'A figure with a report citation is unavailable for this step.',
    sw: 'Takwimu iliyo na rejeleo la ripoti haipatikani kwa hatua hii.',
    plain: 'We don’t have a figure we can trace to a report for this step.',
  },
  approved: { en: '{year} · Treasury Budget Summary, approved column', sw: '{year} · Safu ya bajeti iliyoidhinishwa katika Muhtasari wa Bajeti wa Hazina', plain: '{year} · Treasury’s approved budget column' },
  receipts: { en: '{year} · Reported receipts', sw: '{year} · Fedha zilizopokelewa kulingana na ripoti', plain: '{year} · Money received, as reported' },
  billions: { en: 'KES {amount} billion', sw: 'KES bilioni {amount}', plain: 'KES {amount} billion' },
  millions: { en: 'KES {amount} million', sw: 'KES milioni {amount}', plain: 'KES {amount} million' },
  shillings: { en: 'KES {amount}', sw: 'KES {amount}', plain: 'KES {amount}' },
} satisfies Record<string, Translation>;

export const COUNTY_MONEY_GUIDE_STEP_COPY = {
  'national-share': {
    title: { en: 'Parliament sets the total for counties', sw: 'Bunge huamua jumla ya mgao wa kaunti', plain: 'Parliament sets the amount for all counties' },
    description: {
      en: 'The Division of Revenue Act splits nationally raised revenue between the national and county levels of government. The Treasury’s budget reports the equitable share for all counties.',
      sw: 'Sheria ya Mgawanyo wa Mapato hugawa mapato yaliyokusanywa kitaifa kati ya serikali ya kitaifa na serikali za kaunti. Bajeti ya Hazina ya Kitaifa inaonyesha mgao wa haki wa kaunti zote.',
      plain: 'The law divides revenue raised nationally between the national government and the counties. The Treasury budget shows the share set aside for all counties.',
    },
    measure: { en: 'Equitable share for all counties', sw: 'Mgao wa haki kwa kaunti zote', plain: 'Equitable share for all counties' },
    destination: { en: 'Open the national Budget', sw: 'Fungua Bajeti ya Taifa', plain: 'Open the national budget' },
  },
  'county-allocation': {
    title: { en: 'How counties split the equitable share', sw: 'Jinsi kaunti zinavyogawana mgao wa haki', plain: 'The equitable share is split among counties' },
    description: {
      en: 'The County Allocation of Revenue Act divides the equitable share among counties using the allocation basis approved by Parliament. This example uses Nairobi’s latest reported receipts, which may cover an earlier year than the national budget.',
      sw: 'Sheria ya Mgao wa Mapato kwa Kaunti hugawa mgao wa haki kati ya kaunti kwa kutumia msingi ulioidhinishwa na Bunge. Mfano huu unatumia takwimu za karibuni za fedha zilizopokelewa na Nairobi, ambazo zinaweza kuwa za mwaka uliotangulia wa bajeti ya kitaifa.',
      plain: 'Another law splits the equitable share among the counties using rules Parliament approved. This example shows the latest amount Nairobi reported receiving. Check the year on each figure.',
    },
    measure: { en: 'Nairobi’s equitable share receipts', sw: 'Fedha za mgao wa haki zilizopokelewa na Nairobi', plain: 'Nairobi’s share received' },
    destination: { en: 'Explore Nairobi’s budget', sw: 'Chunguza bajeti ya Nairobi', plain: 'See Nairobi’s budget' },
  },
  additional: {
    title: { en: 'Counties can receive additional funding', sw: 'Kaunti zinaweza kupokea ufadhili wa ziada', plain: 'Counties can receive extra funds' },
    description: {
      en: 'Counties can receive extra allocations alongside the equitable share. Some funding has conditions, such as eligibility for a particular programme.',
      sw: 'Kaunti zinaweza kupata mgao wa ziada pamoja na mgao wa haki. Baadhi ya fedha zina masharti, kama vile kustahiki kushiriki katika mpango maalumu.',
      plain: 'Counties can get extra money on top of their main share. Some funding has rules about who qualifies or how it can be used.',
    },
    measure: { en: 'Additional allocations Nairobi received', sw: 'Mgao wa ziada uliopokelewa na Nairobi', plain: 'Extra funding Nairobi received' },
    destination: { en: 'Explore Nairobi’s finances', sw: 'Chunguza fedha za Nairobi', plain: 'See Nairobi’s finances' },
  },
  'own-revenue': {
    title: { en: 'Counties also collect their own revenue', sw: 'Kaunti pia hukusanya mapato yao', plain: 'Counties raise some money locally' },
    description: {
      en: 'Counties raise some of their own money through property rates, fees and service charges. This figure uses Nairobi’s own-source revenue line. The report lists money retained by facilities separately.',
      sw: 'Kaunti hukusanya sehemu ya fedha zao kupitia kodi za mali, ada na tozo za huduma. Takwimu hii inatumia kipengele cha mapato ya ndani ya Nairobi. Ripoti inaorodhesha kando fedha zinazobakizwa na vituo.',
      plain: 'Counties collect property rates and charge for some services. This figure is Nairobi’s local revenue line. The report lists money kept by facilities separately.',
    },
    measure: { en: 'Nairobi’s ordinary own-source revenue', sw: 'Mapato ya kawaida ya ndani ya Nairobi', plain: 'Nairobi’s ordinary local revenue' },
    destination: { en: 'Open Nairobi’s county profile', sw: 'Fungua wasifu wa Kaunti ya Nairobi', plain: 'Open Nairobi’s county profile' },
  },
} satisfies Record<CountyMoneyGuideStep['key'], Record<'title' | 'description' | 'measure' | 'destination', Translation>>;
