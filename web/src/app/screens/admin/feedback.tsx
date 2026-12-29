import { useState } from 'react';
import { Notice } from '../../../components';
import type { Result } from '../../domain/rules';

export interface Feedback {
  tone: 'success' | 'danger';
  text: string;
}

/** Guarda a mensagem do último retorno de regra. Sucesso só é anunciado DEPOIS do retorno (nunca otimista). */
export function useFeedback(): { feedback: Feedback | null; report: (r: Result<unknown>, successText: string) => boolean; clear: () => void; fail: (text: string) => void } {
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  return {
    feedback,
    report: (r, successText) => {
      setFeedback(r.ok ? { tone: 'success', text: successText } : { tone: 'danger', text: r.message });
      return r.ok;
    },
    clear: () => setFeedback(null),
    fail: (text) => setFeedback({ tone: 'danger', text }),
  };
}

export function FeedbackNotice({ feedback }: { feedback: Feedback | null }) {
  if (!feedback) return null;
  return (
    <Notice tone={feedback.tone} live>
      {feedback.text}
    </Notice>
  );
}
