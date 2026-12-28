import type { Scorecard } from '../../course/mine.ts';
import { cardName } from '../../course/scorecard.ts';
import { deleteCard, saveCard } from '../../store/courses.ts';
import { toast } from '../toast.tsx';

/** Goes at once, with Undo on offer. */
export const removeCard = (card: Scorecard): void => {
  void deleteCard(card.id);
  toast(`${cardName(card)} deleted.`, { label: 'Undo', run: () => void saveCard(card) });
};
