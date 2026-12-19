import type { ReactNode } from 'react';
import { OpenModal } from '../../../shared/cases';

export const dynamic = 'force-dynamic';

export default function ModalPage(): ReactNode {
  return <OpenModal name="Modal" />;
}
