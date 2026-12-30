import type { Metadata } from 'next';
import AccessibilityStatement from './AccessibilityStatement';
import { accessibilityMessages } from './messages';

export const metadata: Metadata = {
  title: accessibilityMessages.title.en,
  description: accessibilityMessages.intro.en,
};

export default function AccessibilityPage() {
  return <AccessibilityStatement />;
}
