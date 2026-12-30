/** The auditor's exact words, and the page of the PDF they are on. */
export interface Receipt { page: number; quote: string }

export interface FailedAccount {
  /** The account's id in the national report */
  id: string;
  verdict: 'wrong' | 'unjudged';
  name: string;
  who: string;
  says: string;
  kes: number;
  label: string;
  page: number;
  receipts: readonly Receipt[];
}

/** The national accounts that failed in the 2024/25 report, written by hand from the pages below. */
export const FAILED_YEAR = '2024/25';
export const FAILED_ACCOUNTS: readonly FailedAccount[] = [
  {
    id: '1071-9', verdict: 'unjudged', name: 'Loans the government promised to cover', who: 'The National Treasury',
    says: 'Three loans were left off the list. The biggest, KES 72.8 billion, is Kenya Ports Authority’s.',
    kes: 83_240_665_430, label: 'left off the list', page: 52,
    receipts: [
      { page: 52, quote: 'does not include guaranteed debts/undischarged guarantee from three (3) entities totalling Kshs.83,240,665,430' },
      { page: 53, quote: 'Kenya Ports Authority Government of Japan 72,759,742,079' },
    ],
  },
  {
    id: '1071-8', verdict: 'wrong', name: 'E-Citizen revenue', who: 'The National Treasury',
    says: 'KES 206.1 billion passed through it, with no accounting system to track the money. The cash it held could not be confirmed.',
    kes: 3_731_559_286, label: 'in cash not confirmed', page: 43,
    receipts: [
      { page: 43, quote: 'did not have a structured framework to record, organize, and analyze its financial data' },
      { page: 43, quote: 'the completeness and accuracy of cash and cash equivalents balance of Kshs.3,731,559,286 could not be confirmed' },
      { page: 44, quote: 'reflects total transfers of Kshs.206,130,045,721' },
    ],
  },
  {
    id: '1065-5', verdict: 'unjudged', name: 'USAID Boresha Jamii health project', who: 'Jaramogi Oginga Odinga University',
    says: 'Digits were missing. It reported KES 313,550 in grants when it had received KES 313,550,043.',
    kes: 313_550_043, label: 'in grants, written wrong', page: 240,
    receipts: [{ page: 240, quote: 'reported at Kshs.313,550 instead of Kshs.313,550,043' }],
  },
  {
    id: '1109-17', verdict: 'wrong', name: 'Malindi health and social project', who: 'Coast Development Authority',
    says: 'Roads, furniture and buildings were recorded the wrong way. After three years, 32 of every 100 shillings promised had arrived.',
    kes: 83_026_663, label: 'recorded wrongly', page: 498,
    receipts: [
      { page: 498, quote: 'the certified works of Kshs.83,026,663 have been erroneously classified as a cash flow from operating activities' },
      { page: 499, quote: 'amounted to Kshs.271,535,110 or 32% of the donor commitment' },
    ],
  },
  {
    id: '1082-10', verdict: 'unjudged', name: 'Health support programme, Kisii', who: 'County Government of Kisii',
    says: '78 health facilities gave no proof of what was in their bank accounts.',
    kes: 13_065_897, label: 'in cash not confirmed', page: 296,
    receipts: [
      { page: 296, quote: 'for bank accounts relating to seventy-eight (78) health facilities' },
      { page: 296, quote: 'the accuracy and completeness of cash and cash equivalents balance of Kshs.13,065,897 could not be confirmed' },
    ],
  },
];
