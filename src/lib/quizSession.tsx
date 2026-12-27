import React, { createContext, useCallback, useContext, useState } from 'react';
import type { QuizMode } from '../types/database';

export interface ActiveQuizSession {
  active: boolean;
  mode: QuizMode | null;
  quizTitle?: string;
}

interface QuizSessionContextValue {
  session: ActiveQuizSession;
  setSession: (next: ActiveQuizSession) => void;
  clearSession: () => void;
  isExamFocus: boolean;
  editorDirty: boolean;
  setEditorDirty: (dirty: boolean) => void;
}

const DEFAULT_SESSION: ActiveQuizSession = {
  active: false,
  mode: null,
};

const QuizSessionContext = createContext<QuizSessionContextValue>({
  session: DEFAULT_SESSION,
  setSession: () => {},
  clearSession: () => {},
  isExamFocus: false,
  editorDirty: false,
  setEditorDirty: () => {},
});

export const QuizSessionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSessionState] = useState<ActiveQuizSession>(DEFAULT_SESSION);
  const [editorDirty, setEditorDirty] = useState(false);

  const setSession = useCallback((next: ActiveQuizSession) => {
    setSessionState((prev) => {
      if (
        prev.active === next.active &&
        prev.mode === next.mode &&
        prev.quizTitle === next.quizTitle
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const clearSession = useCallback(() => {
    setSessionState(DEFAULT_SESSION);
  }, []);

  const isExamFocus = session.active && session.mode === 'exam';

  return (
    <QuizSessionContext.Provider
      value={{ session, setSession, clearSession, isExamFocus, editorDirty, setEditorDirty }}
    >
      {children}
    </QuizSessionContext.Provider>
  );
};

export function useQuizSession(): QuizSessionContextValue {
  return useContext(QuizSessionContext);
}
