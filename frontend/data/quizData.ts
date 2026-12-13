/**
 * Comprehensive quiz data for the Kenya Government Learning Hub.
 *
 * Categories cover the Constitution, government structure, public finance,
 * devolution, rights & freedoms, and the audit/accountability system.
 * Each question includes an explanation shown after the user answers.
 */

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  difficulty: 'easy' | 'medium' | 'hard';
  language?: 'en' | 'sw';
  context?: string;
  sourceUrl?: string;
}

export interface QuizCategory {
  id: string;
  title: string;
  description: string;
  emoji: string;
  gradient: string;
  questions: QuizQuestion[];
}

export const quizCategories: QuizCategory[] = [
  /* ═══════════════════════════════════════════
   * 1. THE CONSTITUTION
   * ═══════════════════════════════════════════ */
  {
    id: 'constitution',
    title: 'The Constitution',
    description: "Test your knowledge of Kenya's 2010 Constitution",
    emoji: '📜',
    gradient: 'from-amber-500 to-orange-600',
    questions: [
      {
        id: 'const-1',
        question: "When was Kenya's current Constitution promulgated?",
        options: ['2005', '2008', '2010', '2013'],
        correctIndex: 2,
        explanation:
          'The Constitution of Kenya 2010 was promulgated on 27 August 2010, replacing the 1963 independence constitution after a national referendum.',
        difficulty: 'easy',
      },
      {
        id: 'const-2',
        question: 'How many chapters does the Constitution of Kenya have?',
        options: ['14', '16', '18', '20'],
        correctIndex: 2,
        explanation:
          'The Constitution has 18 chapters, starting with "Sovereignty of the People" and ending with "Transitional and Consequential Provisions."',
        difficulty: 'medium',
      },
      {
        id: 'const-3',
        question:
          'What share of votes must support an amendment that goes to a referendum under Article 255?',
        options: [
          'A simple majority',
          'Two-thirds majority',
          '75% majority',
          'A majority in every county',
        ],
        correctIndex: 0,
        explanation:
          'Article 255(2) requires a simple majority of citizens voting. It also requires turnout of at least 20% of registered voters in each of at least half the counties.',
        difficulty: 'medium',
      },
      {
        id: 'const-4',
        question: 'Which chapter of the Constitution contains the Bill of Rights?',
        options: ['Chapter 2', 'Chapter 4', 'Chapter 6', 'Chapter 10'],
        correctIndex: 1,
        explanation:
          'Chapter 4 is the Bill of Rights. It runs from Article 19 through Article 59 and covers civil, political, economic, social and cultural rights.',
        difficulty: 'hard',
      },
      {
        id: 'const-5',
        question: 'What is the supreme law of the Republic of Kenya?',
        options: ['Acts of Parliament', 'Presidential decrees', 'The Constitution', 'County laws'],
        correctIndex: 2,
        explanation:
          'Article 2(1) states: "This Constitution is the supreme law of the Republic and binds all persons and all State organs at both levels of government."',
        difficulty: 'easy',
      },
      {
        id: 'const-6',
        question: 'According to the Constitution, sovereignty belongs to whom?',
        options: ['The President', 'Parliament', 'The People of Kenya', 'The Judiciary'],
        correctIndex: 2,
        explanation:
          'Article 1(1): "All sovereign power belongs to the people of Kenya and shall be exercised only in accordance with this Constitution."',
        difficulty: 'easy',
      },
      {
        id: 'const-7',
        question: 'Who has a duty to uphold Kenya’s Constitution?',
        options: ['Only elected representatives', 'Everyone', 'Only judges', 'Only State officers'],
        correctIndex: 1,
        explanation:
          'Article 3 gives everyone a duty to uphold and defend the Constitution.',
        difficulty: 'easy',
      },
      {
        id: 'const-8',
        question: 'Which languages does the Constitution name as Kenya’s official languages?',
        options: [
          'Kiswahili and English',
          'English and Kenyan Sign Language',
          'Kiswahili and Kenyan Sign Language',
          'Kiswahili only',
        ],
        correctIndex: 0,
        explanation:
          'Article 7 names Kiswahili and English as official languages. It also names Kiswahili as the national language.',
        difficulty: 'easy',
      },
      {
        id: 'const-9',
        question:
          'A Kenyan citizen by birth becomes a citizen of another country. What happens to their Kenyan citizenship?',
        options: [
          'It is suspended until they return to Kenya',
          'It must be renewed by registration',
          'It ends when the other citizenship starts',
          'They retain it',
        ],
        correctIndex: 3,
        explanation:
          'Article 16 protects citizenship by birth when a person acquires another country’s citizenship.',
        difficulty: 'medium',
      },
      {
        id: 'const-10',
        question:
          'After the electoral commission verifies a proposal to amend the Constitution by popular initiative, where must it send the draft Bill for consideration?',
        options: [
          'The President’s office',
          'The National Assembly only',
          'Every county assembly',
          'The Supreme Court',
        ],
        correctIndex: 2,
        explanation:
          'Once the Independent Electoral and Boundaries Commission is satisfied that the initiative meets Article 257, it sends the Bill to each county assembly.',
        difficulty: 'hard',
      },
    ],
  },

  /* ═══════════════════════════════════════════
   * 2. GOVERNMENT STRUCTURE
   * ═══════════════════════════════════════════ */
  {
    id: 'government',
    title: 'Government Structure',
    description: "How Kenya's three arms of government work",
    emoji: '🏛️',
    gradient: 'from-emerald-500 to-teal-600',
    questions: [
      {
        id: 'gov-1',
        question: 'What are the three arms/branches of the Kenya Government?',
        options: [
          'Executive, Legislative, Judiciary',
          'President, Senate, Courts',
          'National, County, Municipal',
          'Cabinet, Parliament, Police',
        ],
        correctIndex: 0,
        explanation:
          'Chapter 9 (Executive), Chapter 8 (Legislature), and Chapter 10 (Judiciary) establish the three separate arms with checks and balances.',
        difficulty: 'easy',
      },
      {
        id: 'gov-2',
        question: 'Including the Speaker, how many members does the Constitution provide for in the National Assembly?',
        options: ['290', '349', '350', '416'],
        correctIndex: 2,
        explanation:
          'Article 97: The National Assembly has 350 members — 290 elected from constituencies, 47 women county reps, 12 nominated members, and the Speaker (ex officio).',
        difficulty: 'medium',
      },
      {
        id: 'gov-3',
        question: 'Including the Speaker, how many members does the Constitution provide for in the Senate?',
        options: ['47', '67', '68', '97'],
        correctIndex: 2,
        explanation:
          'Article 98: The Senate has 68 members — 47 elected senators (one per county), 16 women nominees, 2 youth nominees, 2 disability nominees, and the Speaker (ex officio).',
        difficulty: 'medium',
      },
      {
        id: 'gov-4',
        question: 'Who is the head of the Judiciary in Kenya?',
        options: [
          'Attorney General',
          'Chief Justice',
          'Director of Public Prosecutions',
          'Law Society President',
        ],
        correctIndex: 1,
        explanation:
          'The Chief Justice heads the Judiciary and presides over the Supreme Court. The position is established under Article 161 of the Constitution.',
        difficulty: 'easy',
      },
      {
        id: 'gov-5',
        question: 'What is the maximum number of cabinet secretaries the President can appoint?',
        options: ['14', '18', '22', '25'],
        correctIndex: 2,
        explanation:
          'Article 152(1)(d) states the Cabinet consists of not fewer than 14 and not more than 22 Cabinet Secretaries.',
        difficulty: 'hard',
      },
      {
        id: 'gov-6',
        question:
          'Which house votes on the charges at the final stage of presidential impeachment?',
        options: ['Supreme Court', 'Senate', 'National Assembly', 'Both Houses of Parliament'],
        correctIndex: 1,
        explanation:
          'The National Assembly initiates the process. Under Article 145, the President ceases to hold office if at least two-thirds of all senators vote to uphold any charge.',
        difficulty: 'hard',
      },
      {
        id: 'gov-7',
        question: 'Where is a petition challenging the election of the President-elect filed?',
        options: ['The High Court', 'The Court of Appeal', 'The Supreme Court', 'The National Assembly'],
        correctIndex: 2,
        explanation:
          'Article 140 gives the Supreme Court responsibility for hearing and deciding a challenge to the election of the President-elect.',
        difficulty: 'medium',
      },
      {
        id: 'gov-8',
        question: 'Who is the Government’s principal legal adviser?',
        options: [
          'The Attorney-General',
          'The Director of Public Prosecutions',
          'The Chief Justice',
          'The Cabinet Secretary for Interior',
        ],
        correctIndex: 0,
        explanation:
          'Article 156 assigns this advisory role to the Attorney-General.',
        difficulty: 'easy',
      },
      {
        id: 'gov-9',
        question:
          'Which house determines how the counties’ share of national revenue is allocated among counties?',
        options: ['The National Assembly', 'The Senate', 'Each county assembly', 'The Cabinet'],
        correctIndex: 1,
        explanation:
          'Article 96 assigns the allocation among counties to the Senate under the process set out in Article 217.',
        difficulty: 'medium',
      },
      {
        id: 'gov-10',
        question: 'Before the President appoints a Principal Secretary, whose approval is required?',
        options: [
          'The Senate’s',
          'The Cabinet’s',
          'The Public Service Commission’s',
          'The National Assembly’s',
        ],
        correctIndex: 3,
        explanation:
          'Under Article 155, the President nominates from candidates recommended by the Public Service Commission. The National Assembly must approve the appointment.',
        difficulty: 'hard',
      },
    ],
  },

  /* ═══════════════════════════════════════════
   * 3. DEVOLUTION & COUNTIES
   * ═══════════════════════════════════════════ */
  {
    id: 'devolution',
    title: 'Devolution & Counties',
    description: "Kenya's county governments and how they serve you",
    emoji: '🗺️',
    gradient: 'from-violet-500 to-purple-600',
    questions: [
      {
        id: 'dev-1',
        question: 'How many counties does Kenya have?',
        options: ['44', '47', '50', '54'],
        correctIndex: 1,
        explanation:
          'Kenya has 47 counties. Article 6(1) refers to the First Schedule, which lists all 47 by name.',
        difficulty: 'easy',
      },
      {
        id: 'dev-2',
        question:
          'What is the minimum share of national revenue that must go to county governments?',
        options: ['10%', '15%', '20%', '25%'],
        correctIndex: 1,
        explanation:
          'Article 203 sets the minimum equitable share for counties at 15%. The calculation uses the most recent audited revenue accounts that the National Assembly has approved.',
        difficulty: 'medium',
      },
      {
        id: 'dev-3',
        question:
          'Which body recommends the revenue-sharing formula between national and county governments?',
        options: [
          'Treasury',
          'Commission on Revenue Allocation (CRA)',
          'Controller of Budget',
          'Auditor General',
        ],
        correctIndex: 1,
        explanation:
          'The CRA (Article 216) recommends the basis for equitable sharing of revenue between national and county governments.',
        difficulty: 'medium',
      },
      {
        id: 'dev-4',
        question: 'Which of these is NOT a function of county governments?',
        options: ['Health services', 'National defense', 'County roads', 'Agriculture'],
        correctIndex: 1,
        explanation:
          'National defense is a national government function (Fourth Schedule, Part 1). Counties handle health facilities, local roads, agriculture, and many other local services.',
        difficulty: 'easy',
      },
      {
        id: 'dev-5',
        question: 'Which fund helps provide basic services in marginalised areas?',
        options: [
          'County Emergency Fund',
          'Equalisation Fund',
          'Constituency Development Fund',
          'County Stabilisation Fund',
        ],
        correctIndex: 1,
        explanation:
          'Article 204 sets aside 0.5% of national revenue for the Equalisation Fund. It helps bring basic services in marginalised areas closer to the level in the rest of the country.',
        difficulty: 'hard',
      },
      {
        id: 'dev-6',
        question: 'Who leads the county executive committee?',
        options: ['County Commissioner', 'Governor', 'Senator', 'Speaker of the county assembly'],
        correctIndex: 1,
        explanation:
          'Article 179 makes the governor the county’s chief executive. The governor and deputy governor serve on the county executive committee.',
        difficulty: 'easy',
      },
      {
        id: 'dev-7',
        question: 'Which two parts make up a county government?',
        options: [
          'The county assembly and the Senate',
          'The county executive and the National Assembly',
          'The county assembly and the county executive',
          'The county executive and the county commissioner’s office',
        ],
        correctIndex: 2,
        explanation:
          'Article 176 gives every county government an assembly and an executive.',
        difficulty: 'easy',
      },
      {
        id: 'dev-8',
        question: 'Who elects a ward’s representative to the county assembly?',
        options: [
          'Registered voters in that ward',
          'The sitting county assembly',
          'The county executive committee',
          'Members of Parliament in the county',
        ],
        correctIndex: 0,
        explanation:
          'Under Article 177, each ward elects one representative through its registered voters.',
        difficulty: 'easy',
      },
      {
        id: 'dev-9',
        question:
          'If a function is transferred by agreement between national and county governments, who keeps constitutional responsibility for it?',
        options: [
          'The government that receives the function',
          'Both governments automatically share it',
          'The government named for that function in the Fourth Schedule',
          'The Commission on Revenue Allocation',
        ],
        correctIndex: 2,
        explanation:
          'Article 187 leaves constitutional responsibility with the level of government assigned the function by the Fourth Schedule.',
        difficulty: 'hard',
      },
      {
        id: 'dev-10',
        question: 'What can two county governments set up together to carry out shared work?',
        options: [
          'A new constituency',
          'A joint committee or authority',
          'A new house of Parliament',
          'A national State department',
        ],
        correctIndex: 1,
        explanation:
          'Article 189 allows governments to set up joint committees and authorities to cooperate in carrying out their functions.',
        difficulty: 'medium',
      },
    ],
  },

  /* ═══════════════════════════════════════════
   * 4. PUBLIC FINANCE
   * ═══════════════════════════════════════════ */
  {
    id: 'finance',
    title: 'Public Finance',
    description: 'How Kenya raises and spends public money',
    emoji: '💰',
    gradient: 'from-sky-500 to-blue-600',
    questions: [
      {
        id: 'fin-1',
        question: 'Which institution is responsible for collecting taxes in Kenya?',
        options: [
          'Central Bank',
          'National Treasury',
          'Kenya Revenue Authority (KRA)',
          'Controller of Budget',
        ],
        correctIndex: 2,
        explanation:
          'KRA was established in 1995 to collect revenue on behalf of the government. It administers Income Tax, VAT, Customs Duty, and Excise Duty.',
        difficulty: 'easy',
      },
      {
        id: 'fin-2',
        question:
          'Who is the guardian of public finances, ensuring no money is withdrawn without authorization?',
        options: [
          'Auditor General',
          'Controller of Budget',
          'National Treasury CS',
          'Chief Justice',
        ],
        correctIndex: 1,
        explanation:
          'Article 228: The Controller of Budget oversees implementation of budgets and authorizes withdrawals from public funds.',
        difficulty: 'medium',
      },
      {
        id: 'fin-3',
        question: 'What type of tax is VAT?',
        options: [
          'Direct tax on income',
          'Indirect tax on consumption',
          'Property tax',
          'Capital gains tax',
        ],
        correctIndex: 1,
        explanation:
          'VAT is an indirect tax on taxable goods and services. The person who consumes them generally bears the tax.',
        difficulty: 'easy',
      },
      {
        id: 'fin-4',
        question: 'What does the debt-to-GDP ratio compare?',
        options: ['Tax revenue and imports', 'Interest and exports', 'Public debt and the size of the economy', 'Spending and population'],
        correctIndex: 2,
        explanation:
          'The ratio shows debt as a percentage of gross domestic product. The IMF publishes a Kenya series using its general government gross debt measure.',
        difficulty: 'medium',
      },
      {
        id: 'fin-5',
        question: 'Which office audits national and county government accounts?',
        options: [
          'Kenya Anti-Corruption Commission',
          'Office of the Auditor General',
          'Controller of Budget',
          'Ethics and Anti-Corruption Commission',
        ],
        correctIndex: 1,
        explanation:
          'Article 229(4) gives the Auditor-General six months from the end of each financial year to audit and report. Under Article 229(7), the report goes to Parliament or the relevant county assembly.',
        difficulty: 'medium',
      },
      {
        id: 'fin-6',
        question: 'What is the Consolidated Fund?',
        options: [
          'A private investment fund',
          'The main fund for money the national government raises or receives',
          'A county emergency fund',
          'The pension fund for civil servants',
        ],
        correctIndex: 1,
        explanation:
          'Article 206 directs national government receipts into the Consolidated Fund, with exceptions for money that an Act earmarks for another fund or allows an agency to retain for its expenses.',
        difficulty: 'hard',
      },
      {
        id: 'fin-7',
        question: 'Which of these does the Constitution expressly allow a county to impose?',
        options: ['Income tax', 'Value-added tax', 'Customs duties', 'Property rates'],
        correctIndex: 3,
        explanation:
          'Article 209 lets counties impose property rates. Income tax, VAT and customs duties are national taxes.',
        difficulty: 'medium',
      },
      {
        id: 'fin-8',
        question: 'What must provide the authority to waive a tax or licensing fee?',
        options: ['Legislation', 'An audit recommendation', 'A budget estimate', 'A public petition'],
        correctIndex: 0,
        explanation:
          'Article 210 requires a legal basis in legislation to impose, waive or vary either a tax or a licensing fee.',
        difficulty: 'easy',
      },
      {
        id: 'fin-9',
        question: 'What does a county government need before it can borrow?',
        options: [
          'Approval from the Senate and a guarantee from its county assembly',
          'Approval from the county assembly and a guarantee from the national government',
          'Approval from the Auditor-General and a guarantee from its governor',
          'Approval from the National Assembly only',
        ],
        correctIndex: 1,
        explanation:
          'Article 212 requires both a national government guarantee and approval from the borrowing county’s assembly.',
        difficulty: 'hard',
      },
      {
        id: 'fin-10',
        question:
          'Who submits the national government’s revenue and spending estimates to the National Assembly?',
        options: [
          'The Controller of Budget',
          'The Auditor-General',
          'The Cabinet Secretary responsible for finance',
          'The Chairperson of the Commission on Revenue Allocation',
        ],
        correctIndex: 2,
        explanation:
          'Article 221 requires the Cabinet Secretary responsible for finance to submit the national government’s estimates for the next financial year.',
        difficulty: 'medium',
      },
    ],
  },

  /* ═══════════════════════════════════════════
   * 5. RIGHTS & FREEDOMS
   * ═══════════════════════════════════════════ */
  {
    id: 'rights',
    title: 'Rights & Freedoms',
    description: 'Your rights under the Kenyan Constitution',
    emoji: '⚖️',
    gradient: 'from-rose-500 to-red-600',
    questions: [
      {
        id: 'rights-1',
        question:
          'Under the Bill of Rights, who has the right to access information held by the State?',
        options: ['Every person', 'Only government officials', 'Only journalists', 'Every citizen'],
        correctIndex: 3,
        explanation:
          'Article 35(1): Every citizen has the right of access to information held by the State. Note: this right applies specifically to citizens, not all persons.',
        difficulty: 'easy',
      },
      {
        id: 'rights-2',
        question: 'At what age can a Kenyan citizen register as a voter?',
        options: ['16', '18', '21', '25'],
        correctIndex: 1,
        explanation:
          'The minimum age is 18. Article 83 sets the voter registration conditions, and Article 260 defines an adult as someone who has reached 18.',
        difficulty: 'easy',
      },
      {
        id: 'rights-3',
        question:
          'The Constitution requires that no more than two-thirds of elected members of any body shall be of the same gender. This is known as?',
        options: [
          'Gender Equality Principle',
          'Affirmative Action Clause',
          'Two-Thirds Gender Rule',
          'Gender Balance Directive',
        ],
        correctIndex: 2,
        explanation:
          'Article 27(8) requires the State to take measures so that no more than two-thirds of members of elective or appointive bodies are of the same gender.',
        difficulty: 'medium',
      },
      {
        id: 'rights-4',
        question: 'Which Article protects freedom of expression?',
        options: ['Article 19', 'Article 25', 'Article 33', 'Article 40'],
        correctIndex: 2,
        explanation:
          'Article 33: Every person has the right to freedom of expression, including freedom to seek, receive, or impart information or ideas.',
        difficulty: 'hard',
      },
      {
        id: 'rights-5',
        question: 'Which rights CANNOT be limited even during a state of emergency?',
        options: [
          'Freedom of movement and assembly',
          'Freedom from torture, freedom from slavery, right to a fair trial',
          'Right to own property',
          'Freedom of the press',
        ],
        correctIndex: 1,
        explanation:
          'Article 25: Rights that cannot be limited include freedom from torture, freedom from slavery or servitude, the right to a fair trial, and the right to habeas corpus.',
        difficulty: 'hard',
      },
      {
        id: 'rights-6',
        question:
          'Every person has the right to the highest attainable standard of health. This is under which type of rights?',
        options: [
          'Civil rights',
          'Political rights',
          'Economic and social rights',
          'Environmental rights',
        ],
        correctIndex: 2,
        explanation:
          'Article 43 (Economic and Social Rights) guarantees the right to health, housing, food, clean water, social security, and education.',
        difficulty: 'medium',
      },
      {
        id: 'rights-7',
        question: 'How does Article 37 describe an assembly protected by the Bill of Rights?',
        options: [
          'Organised by a registered political party',
          'Held only on private property',
          'Limited to members of recognised associations',
          'Peaceful and unarmed',
        ],
        correctIndex: 3,
        explanation:
          'Article 37 protects peaceful, unarmed assembly, demonstrations, picketing and petitions to public authorities.',
        difficulty: 'easy',
      },
      {
        id: 'rights-8',
        question:
          'An administrative decision is likely to affect someone’s rights adversely. What are they entitled to receive?',
        options: [
          'Written reasons for the decision',
          'An automatic review by Parliament',
          'A suspension of the decision',
          'Compensation before the decision takes effect',
        ],
        correctIndex: 0,
        explanation:
          'Article 47 gives the person a right to written reasons when administrative action has harmed, or is likely to harm, a right or fundamental freedom.',
        difficulty: 'medium',
      },
      {
        id: 'rights-9',
        question: 'Which of these does Article 31 specifically protect from intrusion?',
        options: [
          'A parliamentary debate',
          'A published budget',
          'A person’s private communications',
          'A public court hearing',
        ],
        correctIndex: 2,
        explanation:
          'Article 31 specifically includes communications within the right to privacy.',
        difficulty: 'easy',
      },
      {
        id: 'rights-10',
        question:
          'If someone cannot act in their own name, who can bring a Bill of Rights claim on their behalf?',
        options: [
          'Only a Member of Parliament',
          'Only the Attorney-General',
          'Only the head of the agency involved',
          'Another person acting on their behalf',
        ],
        correctIndex: 3,
        explanation:
          'Article 22 lets someone bring a Bill of Rights claim for a person who cannot act in their own name.',
        difficulty: 'hard',
      },
    ],
  },

  /* ═══════════════════════════════════════════
   * 6. ACCOUNTABILITY & OVERSIGHT
   * ═══════════════════════════════════════════ */
  {
    id: 'accountability',
    title: 'Accountability & Oversight',
    description: 'How Kenyans hold their leaders accountable',
    emoji: '🔍',
    gradient: 'from-cyan-500 to-indigo-600',
    questions: [
      {
        id: 'acc-1',
        question: 'Chapter 6 of the Constitution covers which topic?',
        options: [
          'The Judiciary',
          'Leadership and Integrity',
          'National Security',
          'Public Finance',
        ],
        correctIndex: 1,
        explanation:
          'Chapter 6 sets standards for State officers. Article 73 describes public office as a public trust and sets out the principles of leadership and integrity.',
        difficulty: 'medium',
      },
      {
        id: 'acc-2',
        question: 'Which commission investigates and fights corruption in Kenya?',
        options: [
          'Kenya National Commission on Human Rights',
          'Ethics and Anti-Corruption Commission (EACC)',
          'Commission on Administrative Justice (Ombudsman)',
          'National Police Service Commission',
        ],
        correctIndex: 1,
        explanation:
          'EACC (Article 79) is mandated to combat and prevent corruption and ensure compliance with Chapter 6 on Leadership and Integrity.',
        difficulty: 'easy',
      },
      {
        id: 'acc-3',
        question:
          'Under Article 104, what sets the grounds and procedure for recalling a Member of Parliament?',
        options: ['A party manifesto', 'A Cabinet decision', 'Legislation enacted by Parliament', 'A county assembly motion'],
        correctIndex: 2,
        explanation:
          'Article 104 gives the electorate a right to recall its member of Parliament. It requires Parliament to enact legislation setting the grounds and procedure.',
        difficulty: 'hard',
      },
      {
        id: 'acc-4',
        question: 'What is the role of the Commission on Administrative Justice (Ombudsman)?',
        options: [
          'Prosecuting criminals',
          'Investigating maladministration and resolving public complaints',
          'Appointing judges',
          'Collecting taxes',
        ],
        correctIndex: 1,
        explanation:
          'Section 8 of the Commission on Administrative Justice Act gives the Ombudsman powers to investigate complaints about public administration, including abuse of power and unfair treatment.',
        difficulty: 'medium',
      },
      {
        id: 'acc-5',
        question: 'Which audit opinion says the financial statements meet the reporting framework in all material respects?',
        options: [
          'Qualified opinion',
          'Unqualified (clean) opinion',
          'Adverse opinion',
          'Disclaimer of opinion',
        ],
        correctIndex: 1,
        explanation:
          'An unmodified, or unqualified, opinion describes the financial statements. Under ISSAI 200 it means the audit evidence supports compliance with the applicable reporting framework in all material respects.',
        difficulty: 'medium',
      },
      {
        id: 'acc-6',
        question: 'Where do Kenya’s Constitution and laws require public participation?',
        options: [
          'Only budget-making',
          'Only law-making',
          'Budget-making, law-making, and development planning',
          'Only county planning',
        ],
        correctIndex: 2,
        explanation:
          'The Constitution provides for public participation in Parliament, county assemblies and public finance. Section 115 of the County Governments Act applies it to county planning.',
        difficulty: 'medium',
      },
      {
        id: 'acc-7',
        question: 'What must the Auditor-General’s report say about the use of public money?',
        options: [
          'Whether every item cost less than the year before',
          'Whether the money was used lawfully and effectively',
          'Whether the budget rose faster than inflation',
          'Whether each supplier charged a fixed price',
        ],
        correctIndex: 1,
        explanation:
          'Article 229 requires the audit report to assess whether public money was used lawfully and effectively.',
        difficulty: 'medium',
      },
      {
        id: 'acc-8',
        question:
          'A public officer approves unlawful spending that causes a loss and then leaves office. Who is liable for the loss under the Constitution?',
        options: [
          'The officer who approved the spending',
          'The officer’s successor',
          'The auditors who reported the loss',
          'The Controller of Budget in every case',
        ],
        correctIndex: 0,
        explanation:
          'Article 226 holds an officer liable for the loss caused by their unlawful approval, even after they leave office.',
        difficulty: 'hard',
      },
      {
        id: 'acc-9',
        question:
          'Which principles must guide public procurement when an entity contracts for goods or services?',
        options: [
          'Speed, supplier loyalty and informal negotiation',
          'Lowest price, local ownership and confidentiality',
          'Technical quality, confidentiality and direct negotiation',
          'Fair competition, transparency and cost-effectiveness',
        ],
        correctIndex: 3,
        explanation:
          'Article 227 requires public procurement to be fair, equitable, transparent, competitive and cost-effective.',
        difficulty: 'medium',
      },
      {
        id: 'acc-10',
        question:
          'A State officer receives a gift on an official occasion. Who is the gift for, unless an Act of Parliament provides an exemption?',
        options: [
          'The officer’s political party',
          'The officer personally',
          'The Republic of Kenya',
          'The organising committee',
        ],
        correctIndex: 2,
        explanation:
          'Article 76 treats gifts to a State officer on a public or official occasion as gifts to the Republic. The officer must deliver them to the State unless an Act provides an exemption.',
        difficulty: 'hard',
      },
    ],
  },
];

/* ── Helpers ── */
export function getCategoryById(id: string): QuizCategory | undefined {
  return quizCategories.find((c) => c.id === id);
}

export function getAllQuestions(): QuizQuestion[] {
  return quizCategories.flatMap((c) => c.questions);
}

export function getRandomQuestions(count: number, difficulty?: QuizQuestion['difficulty']): QuizQuestion[] {
  const all = getAllQuestions().filter(question => !difficulty || question.difficulty === difficulty);
  const shuffled = all.sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
}

export const TOTAL_QUESTIONS = quizCategories.reduce((sum, c) => sum + c.questions.length, 0);
