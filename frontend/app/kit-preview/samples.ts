import type { Finding } from '@/components/kit';

/** Real findings from the 2024/25 reports, kept here only to test the list. Not read by any page. */
export const COUNTY_SAMPLE: Finding[] = [
  {
    "key": "oag:sample000000:p53:86",
    "level": "warning",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Delayed Completion of Projects and Idle Projects",
    "text": "The County Executive had incurred an expenditure of Kshs.1,760,546,341 on seven (7) projects. However, one (1) project was completed but not in use, one (1) had stalled one (1) was in complete while four (4) projects status and their details were not provided to enable physical inspection. In the circumstances, value for money for the amount on the projects totalling Kshs.1,760,546,341 could not be confirmed.",
    "plain": {
      "title": "Seven projects, and none shown to be in use",
      "happened": "The county spent KES 1.76B on seven projects. One is finished but not used, one has stopped and one is not finished. The county gave no details on the other four.",
      "second": {
        "label": "What the auditor concluded",
        "text": "It could not be confirmed that the public got value for the money."
      },
      "answer": null,
      "quote": "value for money for the amount on the projects totalling Kshs.1,760,546,341 could not be confirmed",
      "amount_label": "Spent on them",
      "parts": null
    },
    "amount": {
      "kes": 1760546341,
      "label": "Spent on them"
    },
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 53,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p51:80",
    "level": "warning",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Long Outstanding Trade and Other Payables",
    "text": "The statement of financial position reflects trade and other payables balance of Kshs.4,114,800,096 as disclosed in Note 23 to the financial statements. The County Executive total revenue budget amounted to Kshs.8,170,325,023 during the year under review, against trade payables balance of Kshs.4,114,800,096 translating to fifty percent (50%) public debt of the expected total revenue. This was contrary to Regulation 25(1)(d) of the Public Finance Management (County Governments) Regulations, 2015 which provides that the County public debt should not exceed twenty percent (20%) of the County Governments total revenue at any one time. In the circumstances, Management was in breach of the law.",
    "plain": {
      "title": "It owes half of a year’s money",
      "happened": "Unpaid bills are KES 4.11B. The county expected KES 8.17B for the whole year.",
      "second": {
        "label": "The rule",
        "text": "A county may not owe more than 20% of a year’s money."
      },
      "answer": null,
      "quote": "should not exceed twenty percent (20%)",
      "amount_label": "Still owed",
      "parts": null
    },
    "amount": {
      "kes": 4114800096,
      "label": "Still owed"
    },
    "raised_before": true,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 51,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p50:75",
    "level": "serious",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Inaccuracies in Trade and Other Payables",
    "text": "The statement of financial position reflects trade and other payable balance of Kshs.4,114,800,096 as disclosed in Note 23 to the financial statements. However, the detailed movement schedule indicating opening balance, additions and payments made during the year to arrive at the closing balance was not provided for audit. Further, the Controller of Budget report reflects total accounts payables balance of Kshs.2,353,247,286 as at 30 June, 2025 resulting in an unreconciled variance of Kshs.1,761,552,810. In addition, the balance is net of supplier payments adjustment amount of Kshs.151,939,074 which was excluded in the financial statements and whose journal vouchers together with relevant accounting documentation were not provided for audit. In the circumstances, the accuracy and completeness of trade payable balance of Kshs.4,114,800,096 could not be confirmed.",
    "plain": {
      "title": "Two official reports don’t agree on what it owes",
      "happened": "The county’s accounts say it owes KES 4.11B. The Controller of Budget’s report says KES 2.35B.",
      "second": {
        "label": "What the auditor concluded",
        "text": "What the county really owes could not be confirmed."
      },
      "answer": "It did not give the auditor the list of what was added and paid in the year.",
      "quote": "unreconciled variance of Kshs.1,761,552,810",
      "amount_label": "Not explained",
      "parts": null
    },
    "amount": {
      "kes": 1761552810,
      "label": "Not explained"
    },
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 50,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p52:81",
    "level": "warning",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Irregular Payments of Accounts Payables",
    "text": "The statement of financial position reflects trade and other payables balance of Kshs.4,114,800,096 as disclosed in Note 23 to the financial statements. The amount is net off accounts payables payment of Kshs.662,012,881 made during the year under review. However, the payments amounting to Kshs.662,012,881 were made to suppliers not listed in the approved payment plan. This was contrary to Regulation 53 (1) and (2) of the Public Finance Management (County Governments) Regulations, 2015 which requires that except as provided for in the Act and these Regulations, an Accounting Officer of an entity may not authorize payment to be made out of funds earmarked for specific activities for purposes other than those activities and a public officer who makes such unauthorized payment commits an offence under the Act. In the circumstances, Management was in breach of the law.",
    "plain": {
      "title": "Old bills paid outside the approved plan",
      "happened": "The county paid KES 662.0M to suppliers who were not on its approved payment plan.",
      "second": {
        "label": "The rule",
        "text": "Money set aside for one thing may not be spent on another."
      },
      "answer": null,
      "quote": "made to suppliers not listed in the approved payment plan",
      "amount_label": "Paid",
      "parts": null
    },
    "amount": {
      "kes": 662012881,
      "label": "Paid"
    },
    "raised_before": true,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 52,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p50:74",
    "level": "serious",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Inaccuracies in Property, Plant and Equipment",
    "text": "The statement of financial position reflects property, plant and equipment balance of Kshs.3,381,969,160 as disclosed in Note 21 to the financial statements. However, the balance excludes the prior year summary of non-current asset register historical cost balance of Kshs.10,581,122,381. Further, the schedule provided did not indicate date of acquisition, description of assets, location/Registration No. Model, Serial No. cost, ownership documents and status of the assets. In addition, the additions for the year of Kshs.1,181,939,674 were not supported by a detailed schedule indicating date, supplier name, contract No, contract value, description of the asset, payments to-date, project completion date or status indicating whether the asset is in use or not. In addition, a motor vehicle valued at Kshs.7,000,000 did not have a logbook despite the motor vehicle being delivered on 28 March, 2025. Further, the asset additions balance of Kshs.1,181,939,674 differed with the vote book balance of Kshs.1,897,031,941 resulting in an unreconciled variance of Kshs.715,092,267. In the circumstances, the accuracy, completeness, ownership and existence of property, plant and equipment balance of Kshs.3,381,969,160 could not be confirmed.",
    "plain": {
      "title": "New buildings and equipment with no details",
      "happened": "The county says it added KES 1.18B of buildings and equipment. Its spending records say KES 1.90B.",
      "second": {
        "label": "Also in this finding",
        "text": "A vehicle worth KES 7.0M had no logbook. KES 10.58B of older property was left out."
      },
      "answer": null,
      "quote": "the additions for the year of Kshs.1,181,939,674 were not supported by a detailed schedule",
      "amount_label": "Bought this year",
      "parts": null
    },
    "amount": {
      "kes": 1181939674,
      "label": "Bought this year"
    },
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 50,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p47:68",
    "level": "serious",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Anomalies in Payments",
    "text": "The statement of comparison of budget and actual amounts reflects total actual payments of Kshs.6,082,268,227. However, analysis of Integrated Financial Management Information System (IFMIS) data relating to the payments revealed the following issues: 68.1. Unsupported Voided Payments The analysis of IFMIS payments revealed that one thousand two hundred and twenty nine (1,229) transactions amounting to Kshs.1,005,844,071 were voided during the year under review. Budget information indicated that the Controller of Budget had approved payment of these voided transactions. However, Management did not provide explanations or detailed schedule indicating payee, authority for voiding, reason and documentation, actual payee paid and documentation. 68.2. Unauthorised Expenditure Analysis of the payment details revealed that seventeen (17) transactions amounting to Kshs.75,920,449 were paid but the specific line items had not been budgeted for in the respective expenditure item. Management did not provide explanations for not using the chart of accounts to process these transactions. 68.3. Variances Between Integrated Financial Management Information System Payments and Payment Details Analysis of the system payment reports processed against the payments made revealed that there were two hundred and ninety (290) transactions amounting to Kshs.403,784,690 in the Integrated Financial Management Information System (IFMIS) payments whose actual payments amounted to Kshs.12,865,971 resulting to an unexplained variance of Kshs.390,918,719. Management did not provide explanations on how the transactions valued at Kshs.390,918,719 were processed in IFIMIS and reflected in the financial statements. 68.4. Invoices without Corresponding Local Purchase Orders Analysis of the invoices against Local Purchase order (LPOs) revealed that one hundred and ninety-nine (199) transactions amounting to Kshs.573,957,186 were raised but corresponding purchase orders could not be linked to the specific invoice. Management did not provide explanations for not reconciling invoices against LPOs in IFMIS system or whether the matter has been escalated to The National Treasury as the system owner. 68.5. Transactions in IFMIS Payments but not Processed in Payment Details Analysis of the IFMIS payment reports processed against the payments made revealed that there were one thousand seven hundred and seventy-two (1,772) transactions amounting to Kshs.1,874,462,123 that were paid but not captured in payment details as at 30 June, 2025. Management did not provide explanations on the current processing status or reasons for the delay in processing them and how they have been reflected in the financial statements. 68.6. Payments Made Outside IFMIS Comparison of the financial statements supporting schedules against recurrent and development internet banking statements indicated that payments amounting to Kshs.1,132,329,148 were made during the year under review without being processed in IFMIS. Management did not provide explanations on which bank accounts these payments were made from and how they are reflected in the financial statements. In the circumstances, the accuracy, completeness and regularity of payments amounting to Kshs.6,082,274,646 could not be confirmed.",
    "plain": {
      "title": "1,229 payments cancelled with no reason",
      "happened": "The payments had already been approved by the Controller of Budget. Nobody told the auditor who they were for, or why they were cancelled.",
      "second": {
        "label": "Also in this finding",
        "text": "17 payments worth KES 75.9M were not in the budget. 199 invoices worth KES 574.0M had no order."
      },
      "answer": "It gave no explanation.",
      "quote": "one thousand two hundred and twenty nine (1,229) transactions amounting to Kshs.1,005,844,071 were voided",
      "amount_label": "Cancelled payments",
      "parts": null
    },
    "amount": {
      "kes": 1005844071,
      "label": "Cancelled payments"
    },
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 47,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p51:78",
    "level": "note",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Unresolved Prior Year Audit Matters",
    "text": "In the previous year’s audit report several issues were noted in the Report on the Financial Statements, Report on Lawfulness and Effectiveness in the Use of Public Resources and",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 51,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p55:92",
    "level": "warning",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Non-Compliance with the One-Third Rule on Basic Salary",
    "text": "Review of the Integrated Personnel and Payroll Database revealed that two hundred and seventy-six (276) employees had salary deductions in excess of two thirds of their basic pay. This was contrary to Section 19(3) of the Employment Act, 2007 which prohibits such excessive deductions. In the circumstances, Management was in breach of the law.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 55,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p49:72",
    "level": "serious",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Inaccuracies in Cash and Cash Equivalents",
    "text": "The statement of financial position reflects cash and cash equivalent balance of Kshs.223,953,309. However, the balance was not supported by a certificates of bank balances, bank reconciliation statements and cash books. Further, the balance excludes transaction of thirty-six (36) bank accounts. In the circumstances, the accuracy, completeness and existence of cash and cash equivalents balance of Kshs.223,953,309 could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 49,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p25:36",
    "level": "warning",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Assembly of Tana River",
    "heading": "Non-Compliance with the Persons with Disabilities Act, 2025",
    "text": "Review of records revealed that out of the total of one hundred and twenty-four (124) employees, none was representing persons with disabilities. This was contrary to Section 5(1)(e) of Persons with Disabilities Act, 2025 which provides that the Management shall endeavor to secure the reservation of five (5%) percent positions in employment for persons with disabilities. In the circumstances, Management was in breach of the law.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 25,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p55:93",
    "level": "warning",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Delay in Confirmation of Officers on Probation",
    "text": "Review of the payroll for the month of April, 2025 revealed that seventy-five (75) officers had been on probation for more than six (6) months. This was contrary to Section 42(2) of the Employment Act, 2007 which provides that a probationary period shall not be more than six months but it may be extended for a further period of not more than six months with the agreement of the employee. In the circumstances, Management was in breach of the law.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 55,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p56:97",
    "level": "warning",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Failure to Establish Project Steering Committee",
    "text": "The County Executive Management did not establish a Steering Committee to oversee the transition from International Public Sector Accounting Standards (IPSAS) cash to accrual basis of accounting. This was contrary to The National Treasury Circular No.03/2025 dated 14 April, 2025 which provides for establishment of a Project Steering Committee to oversee the transition from IPSAS Cash basis to IPSAS Accrual. In the circumstances, Management was in breach of law.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 56,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p56:95",
    "level": "warning",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Irregular Payments to Jumuiya Economic Development Secretariat",
    "text": "The statement of financial performance reflects use of goods and services amount of Kshs.1,898,155,201. The amount includes Kshs.253,495,083 incurred on hospitality, supplies and service out of which an amount of Kshs.3,000,000 was paid as subscription to Jumiya Economic Development Secretariat that was not supported by any law or policy guidelines. In the circumstances, value for money on the expenditure amounting to Kshs.3,000,000 could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 56,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p51:77",
    "level": "note",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Variances in Transfers from County Revenue Fund",
    "text": "The annual report forward by County Executive Committee Member (CECM) Finance and Economic Planning on page xii reflects transfers from County Revenue Fund for development and conditional grants of Kshs.1,530,914,218 and Kshs.458,967,524 respectively that differ with Note 6 to the financial statements amounts of Kshs.1,597,739,114 and Kshs.392,142,628 resulting in unreconciled variance of Kshs.66,824,896 on the two (2) transfers respectively. My opinion is not modified in respect of these matters.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 51,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p51:76",
    "level": "note",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Budgetary Control and Performance",
    "text": "The statement of comparison of budget and actual amounts reflects final receipts budget and actual on comparable basis of Kshs.8,170,325,023 and Kshs.6,281,398,848 respectively resulting to an under -funding of Kshs.1,888,926,175 or 23% of the budget. However, the County Executive spent Kshs.6,082,268,227 against actual receipts of Kshs.6,281,398,848 resulting in an under expenditure of Kshs.199,130,621. The under-funding affected the planned activities and may have impacted negatively on service delivery to the public.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 51,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p48:69",
    "level": "serious",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Variances Between Financial Statements and Payroll Amounts",
    "text": "The statement of financial performance reflects employee costs of Kshs.2,069,131,947 as disclosed in Note 9 to the financial statements. However, supporting Integrated Payroll and Personnel Database (IPPD) and Human Resource Information System (HRIS) payrolls provided for audit reflected gross salaries of Kshs.1,874,212,387 resulting in an unreconciled variance of Kshs.194,919,560. In the circumstances, the accuracy and completeness of employee costs amounting to Kshs.2,069,131,947 could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 48,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p50:73",
    "level": "serious",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Inaccuracies in Receivables from Exchange Transactions",
    "text": "The statement of financial position reflects receivables from exchange transactions balance of Kshs.56,132,989 as disclosed in Note 18 to the financial statements. The amount includes outstanding imprest balance of Kshs.51,150,364 and rent deposit amount of Kshs.4,982,265. However, the movement schedule from the opening balances was not provided for audit. Further, deposits for water, electricity and fuel accounts were omitted from the financial statements. In the circumstances, the accuracy and completeness of receivables from exchange transactions amount of Kshs.56,132,989 could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 50,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p24:34",
    "level": "note",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Assembly of Tana River",
    "heading": "Unresolved Prior Year Audit Matters",
    "text": "In the previous year’s audit report, several issues were raised under the Report on Financial Statements, Report on Lawfulness and Effectiveness in Use of Public Resources, and Report on Effectiveness of Internal Controls, Risk Management and Governance. Review of the status during the audit revealed that the following eight (8) issues remained unresolved as at 30 June, 2025: S/No. Audit Issues for 2023/2024 1 Inaccurate other pending payables balance 2 Regularity of human resource management practices 3 Lack of training policy/training needs assessment 4 Accounts payables 5 Failure to clear backlog in the interrogation of audit reports 6 Delay in the construction of speaker’s residence 7 Grounded and unaccounted for motor vehicles and motor cycles 8 Action on internal audit reports by the board",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 24,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  },
  {
    "key": "oag:sample000000:p49:71",
    "level": "serious",
    "year": "2024/25",
    "scope": "county",
    "county": "tana-river",
    "group": null,
    "office": "County Executive of Tana River",
    "heading": "Unsupported Transfers to Other Government Entities",
    "text": "The statement of financial performance reflects transfers to other government entities amount of Kshs.734,205,021 as disclosed in Note 11 to the financial statements. However, the detailed schedule provided for audit did not indicate the special purpose bank account number, opening balance, receipts for the year and expenditure returns for the year to arrive at the closing balances. Further, the journal vouchers, payment vouchers, cash books, and bank statements were not provided for audit. In addition, the transfer to other Government entities of Kshs.734,205,021 differed from conditional grants received during the year under review of Kshs.392,142,628 as disclosed in Note 6 to the financial statements resulting in an unreconciled variance of Kshs.342,062,393. In the circumstances, the accuracy and completeness of the expenditure amounting to Kshs.734,205,021 could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on county executives, 2024/25",
      "page": 49,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.8
    }
  }
];

export const MINISTRY_SAMPLE: Finding[] = [
  {
    "key": "oag:sample000001:p245:716",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Unconfirmed Students Enrolment for Capitation Disbursements",
    "text": "The statement of financial performance reflects transfers to other Government entities of Kshs.35,585,067,048 as disclosed in Note 11 to the financial statements. Included in the transfers is Kshs.7,606,873,521 in respect of Free Primary Education (FPE) capitation. The statement also reflects other grants and subsidies of Kshs.85,380,699,783 as disclosed in Note 13 to the financial statements. Included in this amount is subsidies to public entities Kshs.85,363,199,873 which further includes transfers for Junior Secondary Education (JSE) and Free Day Secondary Education (FDSE) of Kshs.30,443,329,679 and Kshs.54,756,266,042 respectively. The disbursement of these funds is based on the students’ enrolment data captured in National Education Management Information System (NEMIS). However, Management did not provide for audit review evidence of the students’ enrollment data in NEMIS having been verified by the respective Sub-County Directors of Education before the funds are transferred to the individual schools. In the circumstances, the accuracy, completeness, and regularity of transfers of Free Primary Education (FPE), Junior Secondary Education (JSE) and Free Day Secondary Education (FDSE) of Kshs.7,606,873,521, Kshs.30,443,329,679 and Kshs.54,756,266,042 respectively totalling to Kshs.92,806,469,242 could not be confirmed.",
    "plain": {
      "title": "Money sent to schools without checking the number of pupils",
      "happened": "The government pays schools for each pupil. The numbers come from an online system called NEMIS. Nobody showed the auditor that they had been checked before the money went out.",
      "second": {
        "label": "The rule",
        "text": "The education officer in each sub-county checks the numbers first."
      },
      "answer": "It gave the auditor no proof of the checks.",
      "quote": "Management did not provide for audit review evidence of the students’ enrollment data in NEMIS having been verified by the respective Sub-County Directors of Education before the funds are transferred to the individual schools.",
      "amount_label": "Amount in question",
      "parts": [
        {
          "label": "Day secondary schools",
          "kes": 54756266042,
          "wrong": false
        },
        {
          "label": "Junior secondary schools",
          "kes": 30443329679,
          "wrong": false
        },
        {
          "label": "Primary schools",
          "kes": 7606873521,
          "wrong": false
        }
      ]
    },
    "amount": {
      "kes": 92806469242,
      "label": "Amount in question"
    },
    "raised_before": true,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 245,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p263:772",
    "level": "note",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "As required by the Kuwait Fund for Arab Economic Development I report based on",
    "text": "my audit that I have obtained all the information and explanations which, to the best of my knowledge and belief, were necessary for the purpose of the audit. Further, adequate accounting records have been kept by the Project, so far as appears from the examination of those records and the Project’s financial statements are in agreement with the accounting records and returns.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 263,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p262:768",
    "level": "note",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Budgetary Control and Performance",
    "text": "The statement of comparison of budget and actual amounts reflects final receipts budget and actual on comparable basis of Kshs.474,000,000 and Kshs.290,511,393 respectively, resulting to an under-funding of Kshs.183,488,607 or 39% of the budget. The under-funding affected the planned activities and may have impacted negatively on service delivery to the public. My opinion is not modified in respect of this matter.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 262,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p261:767",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Expired Performance Bank and Advance Payment Guarantees",
    "text": "The statement of financial position reflects contractors advance payments of Kshs.24,264,383 as disclosed in Note 11 to the financial statements. Included in the balance are advance payment guarantees for two contractors totalling Kshs.10,149,477. However, the guarantees had expired on 29 April, 2025 and 18 July, 2025 and had not been renewed contrary to Regulation 136(2c) of Public Procurement and Asset Disposal Regulations, 2020 which requires the head of a procuring entity to ensure that the bank guarantee does not lapse unless the contractor has done commensurate work or has supplied goods of equivalent value to the guarantee. Further, one of the contractors had failed to mobilize after receiving the advance payment amounting to Kshs.4,203,550. In addition, Management did not recover the advance payments from certified works of four contractors paid a total amount of Kshs.75,791,839. This was contrary to Regulation 136(2)(d) of the Public Procurement and Asset Disposal Regulations, 2020 which requires any payments made to the contractor to be done in a manner to reduce the advance payment progressively. In the circumstances, Management was in breach of the law while the recoverability of the contractors’ advance payments of Kshs.24,264,383 could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 261,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p261:766",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "As required by the KfW Development Bank, I report based on my audit, that I have",
    "text": "obtained all the information and explanations which, to the best of my knowledge and belief, were necessary for the purpose of the audit. Further, adequate accounting records have been kept by the Project, so far as appears from the examination of those records and the Project’s financial statements are in agreement with the accounting records and returns.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 261,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p261:765",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Weak Controls Over Scholarship Awards",
    "text": "As previously reported, the statement of financial performance reflects other transfers (scholarship grants) of Kshs.52,983,793 as disclosed in Note 7 to the financial statements. The summary of overall project performance at page viii indicates that the payment was in respect of three hundred and fifteen (315) learners. However, Management did not provide for audit review evidence that measures were taken to ensure that the scholarships were for the intended beneficiaries. Instead, Management relied on information obtained from the consultant (Foundation) before approving disbursement of funds. Further, Management did not provide current status report of the beneficiaries. In addition. during the year under review, there were no counterpart funds appropriated to implement the Project within the State Department, contrary to Regulation 72(6) of the Public Finance Management (National Government) Regulations, 2015 which provides that national government shall ensure grants are factored in the budgets and counterpart funds appropriated accordingly. In the circumstances, the effectiveness of internal controls over the award of scholarships could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 261,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p260:764",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Unsupported Procurement of Consultancy Services",
    "text": "Records provided for audit indicate that a Foundation was engaged by the State Department to provide Consultancy Services for the Wings to Fly Program. However, documentary evidence of how the Foundation was procured and other documents including needs assessment report, procurement plan, request for proposal, financial and technical proposal and prior approval by KfW – Development Bank to offer the services were not provided for audit review. Management explained that direct award was used because the Foundation had previously been engaged on a competitive basis to provide scholarships. However, functional description and a specification or terms of reference as required by Article 2.1.5 of the Procurement Guidelines of July 2024 were also not provided for audit review. Further, the State Department did not provide a report on the suitability of the Foundation, contrary to Article 2.1.5 of the Procurement Guidelines which states ‘that the Project Executing Agency shall verify the appropriateness and competitiveness of the offer as well as the contract to be concluded and demonstrate the qualification of the selected Bidder’. In the circumstances, the regularity of procurement process of the Foundation could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 260,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p259:760",
    "level": "note",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "As required by the International Development Association, I report based on my",
    "text": "audit that I have obtained all the information and explanations which, to the best of my knowledge and belief, were necessary for the purpose of the audit. Further, adequate accounting records have been kept by the Project, so far as appears from the examination of those records and the Project’s financial statements are in agreement with the accounting records and returns.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 259,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p259:756",
    "level": "note",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Unresolved Prior Year Matters",
    "text": "In the audit report of the previous year, several issues were raised under the Report on Financial Statements, Report on Lawfulness and Effectiveness in use of Public Resources, and Report on Effectiveness of Internal Controls, Risk Management and Governance as indicated below. However, Management had not resolved the issues as at 30 June, 2025. No. Audit Issue 1. Unsupported Consultancy Payments 2. Improper Constitution of Contract Implementation Committee 3. Unsupported Revision of Contract Durations 4. Projects not Commenced 5. Delay in Completion of Infrastructure Projects 6. Stalled Construction Projects 7. Poor Workmanship and Incomplete Works",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 259,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p258:755",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Unsupported Consultancy Payments",
    "text": "The statement of financial performance reflects expenditure on use of goods and services of Kshs.569,786,741 as disclosed in Note 7 to the financial statements. The amount includes consultancy services expenditure of Kshs.369,594,074, out of which Kshs.96,096,584 relates to consultancy works for design, clerks of works and supervision of projects in thirty (30) Counties. However, Management could not confirm the payments were made based on the percentage of works completed as stipulated in the contract documents. In the circumstances, the validity and value for money on consultancy services expenditure of Kshs.96,096,584 could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 258,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p258:754",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "The GoK/UNICEF Country Programme Action Plan, 2014-2016 requires that I",
    "text": "report on the legal or regulatory requirements, or on performance information disclosed. These matters require expressing a separate opinion as to the Programme’s compliance with laws and regulations. I believe that the audit evidence I have obtained is sufficient and appropriate to provide a basis for my conclusion.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 258,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p258:753",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Dormant Status of the Project",
    "text": "As previously reported, the annual report and financial statements indicate that the Programme started in September, 2006 with the objective of expanding and improving early childhood development and education for the most vulnerable and disadvantaged children. The Government of Kenya was required to contribute 10% while UNICEF was to provide 90% of the funds. However, it was observed that for over two (2) years, the Programme had not been budgeted within the State Department budget with the last expenditure being incurred in the financial year 2019-2020. Further, there was no status report on the Programme implementation and details on the program grant/credit number therefore the extent of UNICEF contribution and Government of Kenya contribution could not be confirmed. In addition, the Statement of Performance Against Programme’s Predetermined Objectives states that “the objectives are not clear as the Programme has stalled since the financial year 2015/2016”. In the circumstances, the status of the Programme as at 30 June, 2025 could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 258,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p257:750",
    "level": "note",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Unresolved Prior Year Matter",
    "text": "In the audit report of the previous year, an issue was raised under the Report on the Effectiveness of Internal Controls, Risk Management and Governance. However, Management had not resolved the issue or given any explanation for failure to implement the recommendations.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 257,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p257:749",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Unsupported Cash Adjustment",
    "text": "The statement of financial position reflects a nil cash and cash equivalents balance as disclosed in Note 8 to the financial statements which agrees with the board of survey report and the cash book balance. However, the statement of net changes in assets reflects negative adjustment of Kshs.503,350 in respect of July, 2024 brought forward balances for which supporting documents were not provided for audit review. Further, bank reconciliation statement, bank statement and certificate of bank balance as at 30 June, 2025 were also not provided for audit review. Although Management attributed the lack of documents to the closure of the project account by the bank for being dormant, a letter confirming the closure was not provided for audit review. In the circumstances, the accuracy and fair statement of cash and cash equivalents balances as of 30 June, 2025 could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 257,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p257:748",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "As required by International Development Association (IDA), I report based on my",
    "text": "audit that I have obtained all the information and explanations which to the best of my knowledge and belief, were necessary for the purpose of the audit. Further, adequate accounting records have been kept by the Program, so far as appears from the examination of those records and the Program’s financial statements are in agreement with the accounting records and returns.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 257,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p256:747",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Failure to Hold Quarterly Meetings",
    "text": "During the year under review, the National Steering Committee held only one meeting contrary to the Paragraph (2)(b) of Section 2 of the Financing Agreement which provides that the National Steering Committee shall meet quarterly, and shall be responsible for approving the Annual Work Plan and Budget ensuring that activities are aligned with any changes in policy and reform and that there is adequate staff to support the operations, facilitating interventions with the relevant directorates and agencies, following up on the implementation of key fiduciary and safeguard actions. In the circumstances, the Program did not benefit from the oversight role and advice from the committee.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 256,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p256:746",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Lack of a Procurement Plan",
    "text": "The statement of financial performance reflects use of goods and services amounting to Kshs.538,898,424 as disclosed in Note 8 to the financial statements. However, during the year, Management did not prepare an annual procurement plan as part of the annual budget preparation process. This was contrary to Section 45(3)(a) of the Public Procurement and Asset Disposal Act, 2015 which states that “all procurement processes shall be within the approved budget of the procuring entity and shall be planned by the procuring entity through an annual procurement plan”. In the circumstances, Management was in breach of the law.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 256,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p255:744",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Slow Draw of Projects Funds",
    "text": "The Funding summary at page x under the Program Information and Overall Performance reflects total Donor Commitment of Kshs.35,338,664,850 and Government of Kenya commitment of Kshs.14,604,640,000 all totalling Kshs.49,943,304,850 over the Program’s life ending on 31 December, 2026. However, only Kshs.28,261,094,723 had been drawn as at 30 June, 2025 resulting to an undrawn balance of Kshsh.21,682,210,127 or 43% of the total commitment. This is indicative of low absorption of funds and the Project may not fully implement the planned activities within the project life. In the circumstances, the slow draw down of funds may negatively impact on the service delivery to the public.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 255,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p255:743",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Unapproved Budget",
    "text": "The statement of comparison of budget and actual amounts reflects final receipts and expenditure budget amounts of Kshs.13,914,157,746 and Kshs.13,423,191,094 respectively. However, there was no evidence of the budget having been approved by the National Steering Committee, contrary to the requirement of article 1(A)(2) of Schedule 2 of the Financing Agreement dated 14 April, 2022, thus casting doubts on the authenticity of the budget amounts. In the circumstances, Management was in breach of the Financing Agreement.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 255,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p254:741",
    "level": "note",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Unresolved Prior Years Matters",
    "text": "In the audit report of the previous year, several issues were raised under the Report on Financial Statements, Report on Lawfulness and Effectiveness in use of Public Resources, and Report on Effectiveness of Internal Controls, Risk Management and Governance as indicated below. Although Management indicated that the issues had been resolved, evidence to that effect was not provided for review. No. Audit Issue 1. Inaccurate Receipt Amount 2. Unsupported Bank Balance 3. Unsupported Deposits and Retentions 4. Unsupported Budget and Under-Funding 5. Failure to Maintain Separate Banking Arrangements 6. Undrawn Loan Balances and Delays in Remittance of Counterpart Funds 7. Overdrawn Bank Account",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 254,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p254:740",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Unreconciled Special Deposits Balances",
    "text": "Note 17 to the financial statements discloses special deposit accounts DLI account balance of Kshs.4,325,501,281 while the special deposit accounts statements reflect a balance of Kshs.4,306,961,432, resulting to an unreconciled variance of Kshs.18,539,849. In the circumstances, the accuracy and fair statement of the special deposit account balance of Kshs.4,306,961,432 could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 254,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p254:738",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Lack of a Depreciation Policy",
    "text": "The statement of financial position reflects Kshs.84,612,384 in respect of property plant and equipment as disclosed in Note 11 to the financial statements. The balance was net of the annual depreciation amount of Kshs.7,899,210. However, the policy on depreciation was not disclosed under the summary of significant accounting policies. In the circumstances, the effectiveness of internal controls on management of property, plant and equipment could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 254,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p253:736",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Irregular Procurement of Consultancy Services",
    "text": "The statement of financial performance reflects use of goods and services amounting to Kshs.319,577,919. Included in this amount is training expenses amounting to Kshs.24,807,734. Review of procurement records revealed that, the Project procured consultancy services to undertake training for Senior and lower cadre officers. The proposal was awarded to a Consultancy firm at a contract sum of Kshs.15,528,000. However, Management did not provide the notification of intention to award, the overall technical scores, scores assigned for each criterion and sub-criterion to each consultant by each panelist, the final combined scores and the final ranking of the consultants. Further, the consultancy services were not contained in the procurement plan and was not identified as an activity in the Project Procurement Strategy for Development. This was contrary to Section 53(2) of the Public Procurement and Asset Disposal Act, 2015, which provides that an Accounting Officer shall prepare an annual procurement plan which is realistic in a format set out in the Regulations. In the circumstances, Management was in breach of the law.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 253,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p250:733",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Delayed Draw Down of Loan and Remittance of Counterpart Funds",
    "text": "The Funding Summary under the Project Information and Overall Performance reflects Donor commitment amount of Kshs.4,947,445,150 over the Project life from 05 August, 2022 to 31 December, 2026 which included Government of Kenya commitment of Kshs.1,233,500,000. However, only Kshs.1,494,989,899 had been drawn as at 30 June, 2025, resulting to undrawn balance of Kshs.3,452,455,251 or 70% of the funding. Further, during the year under review, there was no counterpart funds contribution by the Government of Kenya. This was contrary to the Disbursement and Financial Information Letter which requires IDA Credit, IDA Grant and Government of Kenya to finance 38.5%, 16.5% and 45% of expenditure. In the circumstances, the low absorption may affect the planned Project activities and may have impacted negatively on service delivery to the public while the Government of Kenya is in breach of the agreement.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 250,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p249:729",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Understaffing and Overstaffing in Various Positions",
    "text": "The approved staff establishment reflects staff in-post of four thousand eight hundred and ninety (4,890) staff against an approved establishment of nine thousand five hundred and eighty-seven (9,587), resulting to understaffing of four thousand six hundred and ninety- seven (4,697). Further, the approved staff establishment reflects staff in-post for various positions totalling four hundred and thirty-six (436) staff against an approved establishment of one thousand and fifty-two (1,052), resulting to overstaffing by six hundred and sixteen (616) positions. In the circumstances, the understaffing affected the performance of the State Department and the Management was in the violation of the staff establishment.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 249,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p249:728",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Nugatory Interest Expenditure",
    "text": "The statement of financial performance reflects use of goods and services amount of Kshs.8,684,870,443 as disclosed in Note 10 to the financial statements. Included in the amount was other operating expenses of Kshs.8,333,546,215, which further includes interest on court fines of Kshs.10,445,098 which are avoidable costs and hence nugatory. In the circumstances, value for money has not been realized on the expenditure of Kshs.10,445,098 on interest on court fines.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 249,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p249:727",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Failure to Reserve Procurement for Special Groups",
    "text": "During the year under review, the State Department procured goods, works and services amounting to Kshs.1,824,083,215. However, review of the reports on preferences and reservation schemes revealed payments amounting to Kshs.334,560,897 to enterprises owned by the youth, women and persons living with disability, which is approximately 18% of the procurement budget. This was contrary to the requirements of Sections 53(6) and 157(5) & (10) of the Public Procurement and Asset Disposal Act, 2015 which provide for at least 30%. In the circumstances, Management was in breach of the law.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 249,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p248:725",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Failure to Deduct and Remit Public Procurement Capacity Building Levy",
    "text": "During the year under review, the State Department procured goods, works and services amounting to Kshs.1,824,083,215. However, the State Department did not deduct and remit the public procurement capacity building levy amounting to Kshs.547,225. This was contrary to the Public Procurement Regulatory Authority (PPRA) Circular No.01/2024 referenced PPRA/6/5 VOL.11(224) dated 30th August 2024 provides that all procuring entities are required to remit a 0.03% Capacity Building Levy for each procurement transaction conducted from September 2024 onwards. This levy is to be remitted to PPRA by the twentieth (20th) day of the subsequent month failure to which a penalty of 5% of the outstanding levy amounts shall apply for each and every month the levy amount remains unpaid. Further, the penalty of 5% of the outstanding levy amounts remains unpaid. Failure to pay the levy attracts a penalty of 5% of the outstanding levy amount, which is unbudgeted. In the circumstances, Management was in breach of the law.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 248,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p248:724",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Long Outstanding Trade and Other Payables",
    "text": "The statement of financial position reflects trade and other payables balance of Kshs.325,948,503 as disclosed in Note 17 to the financial statements. However, included in the balance and as disclosed in ageing analysis at Note 17, is a balance of Kshs.70,711,912 which had been outstanding for over three (3) years. Management has not rendered satisfactory explanation for the delay in settlement of the liabilities. Failure to settle payables during the year to which they relate distorts the financial statements and adversely affects the budgetary provisions for the subsequent year as they form a first charge while the State Department is at risk of incurring penalties and interest with the continued delays in settlement.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 248,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p247:723",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Unauthorized Re-allocations of Infrastructure Grants",
    "text": "Included in the infrastructure grants transfers of Kshs.1,395,500,000 is Kshs.672,500,000 disbursed to one hundred and six (106) schools that were not in the State Department approved budget list. As a result, two hundred and nine (209) schools in the approved list with total approved budget of Kshs.756,500,000 were only funded to the tune of Kshs.84,000,000. Further, comparison of the approved infrastructure grants budget with actual disbursement schedules revealed that eleven (11) schools were funded to the tune of Kshs.381,000,000 against their approved budget of Kshs.97,000,000, resulting in underfunding to fifty-seven (57) schools which received Kshs.181,500,000 instead of the approved budget amount of Kshs.377,500,000. This was contrary to Section 43 (1) (a) of the Public Finance Management Act, 2012 which states that “An accounting officer may reallocate funds from the authorized use but may not reallocate funds where the funds are appropriated for transfer to another government entity or person”. In the circumstances, Management was in breach of the law.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 247,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p246:719",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Unrecorded Trade and Other Payables",
    "text": "The statement of financial position reflects trade and other payables balance of Kshs.325,948,503 as disclosed in Note 17 to the financial statements. However, the balance excludes amounts owed to Postal Corporation of Kenya of Kshs.1,482,472. In the circumstances, the accuracy and completeness of the trade and other payables balance of Kshs.325,948,503 could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 246,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p245:717",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Unsupported Receivables from Non-Exchange Transactions",
    "text": "The statement of financial position reflects receivables from non-exchange transactions balance of Kshs.293,486,564 as disclosed in Note 15 to the financial statements. Included in the balance was an amount of Kshs.39,919,131 in respect of foreign attaché which was outstanding as of the close of the financial year. However, as at the time of audit there was no evidence of the balance having been refunded to the State Department casting doubt as to existence. In the circumstances, the accuracy and completeness of receivables from non-exchange transactions balance of Kshs.293,486,564 as at 30 June, 2025 could not be confirmed.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 245,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p245:715",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Non-Adherence to Cut Off Procedures on Disbursement of Infrastructure",
    "text": "Grants The statement of financial performance reflects transfers to other Government entities of Kshs.35,585,067,048 as disclosed in Note 11 to the financial statements. Included in the transfers are infrastructure grants disbursement of Kshs.1,395,500,000 to two hundred and ninety-five (295) primary and secondary schools as per the approved budget made in July, 2025. However, disbursements were made in July, 2025 outside the reporting period for the financial year 2024/2025 resulting in violation of cut off procedures. In the circumstances, the transfers to other Government entities amount are overstated by Kshs.1,395,500,000.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 245,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  },
  {
    "key": "oag:sample000001:p246:718",
    "level": "warning",
    "year": "2024/25",
    "scope": "national",
    "county": null,
    "group": "education",
    "office": "State Department for Basic Education",
    "heading": "Inaccuracy in Receivables from Non-exchange Transactions",
    "text": "The statement of financial position reflects receivables from non-exchange transactions balance of Kshs.293,486,564 as disclosed in Note 15 to the financial statements. However, eCitizen revenue accountability statement for the year ended 30 June, 2025 reflects amount transferred to the State Department of Kshs.10,310,270 and balance payable of Kshs.274,883,700 totalling to Kshs.285,193,970. However, the State Department has not incorporated the amount in the financial statements. In the circumstances, the income and receivables from non-exchange transactions is understated by Kshs.285,193,970.",
    "plain": null,
    "amount": null,
    "raised_before": false,
    "report": {
      "title": "Auditor-General’s report on ministries, 2024/25",
      "page": 246,
      "url": "https://www.oagkenya.go.ke/",
      "copy_url": null,
      "size_mb": 13.2
    }
  }
];
