import React from 'react';
import { Link } from 'react-router-dom';
import { HelpCircle, Lock, LockOpen } from 'lucide-react';
import { formatVnd } from '../lib/donations';
import { formatGradeLevelLabel } from '../lib/studyTrack';
import { QuizQrModal } from '../components/QuizQrModal';
import { PrintableExamSheet } from '../components/quiz/PrintableExamSheet';
import { QuizIntroView } from '../components/quiz/QuizIntroView';
import { QuizDraftConflictModal, QuizGuestPromptModal } from '../components/quiz/QuizLobbyModals';
import { QuizResultView } from '../components/quiz/QuizResultView';
import { QuizTakingView } from '../components/quiz/QuizTakingView';
import { useQuizSessionController } from '../components/quiz/useQuizSessionController';

export const QuizPage: React.FC = () => {
  const c = useQuizSessionController();

  if (c.loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-12">
        <div className="h-64 animate-pulse rounded-3xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  if (!c.quiz) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-3xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
          <HelpCircle className="mx-auto mb-3 h-10 w-10 text-slate-400" />
          <h1 className="text-lg font-bold">Không tìm thấy bộ đề</h1>
          <p className="mt-1 text-sm text-slate-500">
            Bộ đề có thể đã bị xóa hoặc đang ở chế độ riêng tư.
          </p>
          <Link
            to="/courses"
            className="mt-4 inline-block rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
          >
            Quay lại kho đề
          </Link>
        </div>
      </div>
    );
  }

  if (c.phase === 'lobby' && c.rawQuestions.length === 0 && c.lockedCollectionInfo) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="rounded-3xl border border-amber-200/80 bg-white p-8 shadow-sm dark:border-amber-900/50 dark:bg-slate-900">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
            <Lock className="h-7 w-7" />
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-3 py-1 text-xs font-extrabold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
            Tuyển tập trả phí • {formatVnd(c.lockedCollectionInfo.price_vnd)}
          </span>
          <h1 className="mt-3 text-xl font-extrabold text-slate-900 dark:text-white">
            {c.quiz.title}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Bộ đề này nằm trong phần mở khóa trọn bộ của tuyển tập{' '}
            <strong>{c.lockedCollectionInfo.title}</strong>. Bạn có thể học thử các đề miễn phí
            đầu tiên hoặc mở khóa trọn bộ để truy cập toàn bộ đề thi trong series.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              to={`/courses?tab=collections&collection=${c.lockedCollectionInfo.id}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-indigo-700"
            >
              <LockOpen className="h-4 w-4" />
              Mở khóa trọn bộ ({formatVnd(c.lockedCollectionInfo.price_vnd)})
            </Link>
            <Link
              to="/courses?tab=collections"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Quay lại Tuyển tập
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ==================== LOBBY SCREEN ====================
  if (c.phase === 'lobby') {
    const printSchoolLabel = c.effectiveIsThpt
      ? 'THPT QUIZ • ÔN THI THPT QUỐC GIA'
      : c.effectiveIsEnglishTrack
        ? 'ENG QUIZ • ÔN THI TIẾNG ANH QUỐC TẾ'
        : 'HNUE QUIZ • ÔN THI CỘNG ĐỒNG';
    const printGradeLabel = formatGradeLevelLabel(c.quiz.grade_level);

    return (
      <>
        <QuizIntroView
          quiz={c.quiz}
          rawQuestionCount={c.rawQuestions.length}
          userId={c.user?.id}
          userProgress={c.userQuizProgress}
          pendingDraft={c.pendingDraft}
          onDiscardDraft={c.discardSavedDraft}
          onRestoreDraft={c.restoreSavedDraft}
          bookmarked={c.bookmarked}
          bookmarkBusy={c.bookmarkBusy}
          onToggleBookmark={c.handleToggleBookmark}
          onToggleHype={c.handleToggleHype}
          togglingHype={c.togglingHype}
          onDeleteQuiz={c.handleDeleteQuiz}
          deletingQuiz={c.deletingQuiz}
          printMenuRef={c.printMenuRef}
          showPrintMenu={c.showPrintMenu}
          onTogglePrintMenu={() => c.setShowPrintMenu((v) => !v)}
          preparingPrint={c.preparingPrint}
          printIncludeOmr={c.printIncludeOmr}
          onChangePrintIncludeOmr={c.setPrintIncludeOmr}
          onPrintExam={c.handlePrintExam}
          omrMcqCount={c.printMeta.omrMcqCount}
          omrTfCount={c.printMeta.omrTfCount}
          omrShortCount={c.printMeta.omrShortCount}
          omrShortWarnings={c.printMeta.omrShortWarnings}
          copiedLink={c.copiedLink}
          onCopyShareLink={c.handleCopyShareLink}
          onOpenQrModal={() => c.setShowQrModal(true)}
          openReportsCount={c.openReportsCount}
          saveSyncWarning={c.saveSyncWarning}
          onRequestStartMode={c.handleRequestStartMode}
          onStartMistakes={() => c.startSession('mistakes')}
          wrongQuestionCount={c.wrongQuestionIds.size}
          ratings={c.ratings}
          ratingAvg={c.ratingAvg}
          hasUserAttempted={c.hasUserAttempted}
          onRatingsChange={c.setRatings}
          leaderboard={c.leaderboard}
        />

        <PrintableExamSheet
          quiz={c.quiz}
          rawQuestionsCount={c.rawQuestions.length}
          printOrderedQuestions={c.printMeta.printOrderedQuestions}
          preparingPrint={c.preparingPrint}
          printOmrOnly={c.printOmrOnly}
          printIncludeOmr={c.printIncludeOmr}
          printIncludeAnswers={c.printIncludeAnswers}
          printSchoolLabel={printSchoolLabel}
          printGradeLabel={printGradeLabel}
          printQrDataUrl={c.printQrDataUrl}
          omrQrDataUrl={c.omrQrDataUrl}
          activeBrand={c.activeBrand}
          effectiveIsThpt={c.effectiveIsThpt}
          effectiveIsEnglishTrack={c.effectiveIsEnglishTrack}
          isCambridgeExam={c.isCambridgeExam}
          isMatrixExam={c.isMatrixExam}
          isMixedPrintFormat={c.printMeta.isMixedPrintFormat}
          isLegacyThreePartPrint={c.printMeta.isLegacyThreePartPrint}
          hasMultiSelectQuestions={c.printMeta.hasMultiSelectQuestions}
          hasTrueFalseQuestions={c.printMeta.hasTrueFalseQuestions}
          hasShortAnswerQuestions={c.printMeta.hasShortAnswerQuestions}
          hasDropdownQuestions={c.printMeta.hasDropdownQuestions}
          tfHeaderHint={c.printMeta.tfHeaderHint}
          printPartPoints={c.printMeta.printPartPoints}
          omrMcqCount={c.printMeta.omrMcqCount}
          omrMultiCount={c.printMeta.omrMultiCount}
          omrTfCount={c.printMeta.omrTfCount}
          omrShortCount={c.printMeta.omrShortCount}
          omrDropdownCount={c.printMeta.omrDropdownCount}
          omrMultiOptionCounts={c.printMeta.omrMultiOptionCounts}
          omrTfStatementCounts={c.printMeta.omrTfStatementCounts}
          omrDropdownSpecs={c.printMeta.omrDropdownSpecs}
        />

        <QuizQrModal open={c.showQrModal} onClose={() => c.setShowQrModal(false)} quiz={c.quiz} />

        <QuizDraftConflictModal
          pendingDraftConflictMode={c.pendingDraftConflictMode}
          pendingDraft={c.pendingDraft}
          onClose={() => c.setPendingDraftConflictMode(null)}
          onStartFresh={c.proceedStartMode}
          onRestoreDraft={c.restoreSavedDraft}
        />

        <QuizGuestPromptModal
          pendingGuestMode={c.pendingGuestMode}
          skipGuestPromptSession={c.skipGuestPromptSession}
          onChangeSkip={c.setSkipGuestPromptSession}
          onClose={() => c.setPendingGuestMode(null)}
          onContinueAsGuest={c.handleContinueAsGuest}
          onGoToLogin={() => {
            c.setPendingGuestMode(null);
            c.navigate('/login', { state: { from: c.location.pathname } });
          }}
        />
      </>
    );
  }

  // ==================== RESULT SUMMARY SCREEN ====================
  if (c.phase === 'result') {
    return (
      <QuizResultView
        quiz={c.quiz}
        userId={c.user?.id}
        mode={c.mode}
        isCambridgeExam={c.isCambridgeExam}
        effectiveIsEnglishTrack={c.effectiveIsEnglishTrack}
        isEducationPsychQuiz={c.isEducationPsychQuiz}
        isThptQuiz={c.isThptQuiz}
        shortAnswerWeight={c.activeShortAnswerWeight}
        scoreOutOf10={c.scoreOutOf10}
        correctCount={c.correctCount}
        elapsedSeconds={c.elapsedSeconds}
        tabSwitchCount={c.tabSwitchCount}
        scoreSummary={c.scoreSummary}
        sessionPartPoints={c.sessionPartPoints}
        saveSyncWarning={c.saveSyncWarning}
        hasUserAttempted={c.hasUserAttempted}
        submitting={c.submitting}
        ratings={c.ratings}
        onRatingsChange={c.setRatings}
        sessionQuestions={c.sessionQuestions}
        answers={c.answers}
        tfAnswers={c.tfAnswers}
        shortAnswers={c.shortAnswers}
        multiSelectAnswers={c.multiSelectAnswers}
        dropdownMatchAnswers={c.dropdownMatchAnswers}
        writingGrades={c.writingGrades}
        writingGradeErrors={c.writingGradeErrors}
        gradingWritingIds={c.gradingWritingIds}
        onRetryWritingGrade={c.handleRetryWritingGrade}
        reportingId={c.reportingId}
        reportReason={c.reportReason}
        reportSent={c.reportSent}
        onToggleReport={(qId) => c.setReportingId((prev) => (prev === qId ? null : qId))}
        onChangeReportReason={c.setReportReason}
        onSubmitReport={c.handleSubmitReport}
        onRetry={() => c.startSession(c.mode)}
        onPracticeWrong={(wrongOnes) => c.startSession('mistakes', wrongOnes)}
        onBackToLobby={() => c.setPhase('lobby')}
        bookmarkedQuestionIds={c.bookmarkedQuestionIds}
        onToggleBookmarkQuestion={(qId) => void c.handleToggleQuestionBookmark(qId)}
      />
    );
  }

  // ==================== RUNNING QUIZ SCREEN ====================
  return (
    <QuizTakingView
      quiz={c.quiz}
      mode={c.mode}
      canReport={Boolean(c.user)}
      isCambridgeExam={c.isCambridgeExam}
      isEnglishTrack={c.effectiveIsEnglishTrack}
      isEducationPsychQuiz={c.isEducationPsychQuiz}
      isMatrixTheoryQuiz={c.isMatrixTheoryQuiz}
      isThptMathQuiz={c.isThptMathQuiz}
      activeShortAnswerWeight={c.activeShortAnswerWeight}
      sessionQuestions={c.sessionQuestions}
      currentIndex={c.currentIndex}
      onChangeIndex={c.setCurrentIndex}
      answers={c.answers}
      tfAnswers={c.tfAnswers}
      checkedTfMap={c.checkedTfMap}
      shortAnswers={c.shortAnswers}
      checkedShortMap={c.checkedShortMap}
      multiSelectAnswers={c.multiSelectAnswers}
      checkedMultiMap={c.checkedMultiMap}
      dropdownMatchAnswers={c.dropdownMatchAnswers}
      checkedDropdownMap={c.checkedDropdownMap}
      flagged={c.flagged}
      onToggleFlag={(qId) => c.setFlagged((prev) => ({ ...prev, [qId]: !prev[qId] }))}
      secondsLeft={c.secondsLeft}
      elapsedSeconds={c.elapsedSeconds}
      tabSwitchCount={c.tabSwitchCount}
      tabWarning={c.tabWarning}
      onDismissTabWarning={() => c.setTabWarning(null)}
      scoreSummary={c.scoreSummary}
      sessionPartPoints={c.sessionPartPoints}
      bookmarkedQuestionIds={c.bookmarkedQuestionIds}
      onToggleBookmarkQuestion={(qId) => void c.handleToggleQuestionBookmark(qId)}
      reportingId={c.reportingId}
      reportReason={c.reportReason}
      reportSent={c.reportSent}
      onToggleReport={(qId) => c.setReportingId((prev) => (prev === qId ? null : qId))}
      onChangeReportReason={c.setReportReason}
      onSubmitReport={c.handleSubmitReport}
      highlightsByKey={c.highlightsByKey}
      highlightColor={c.highlightColor}
      onChangeHighlightColor={c.setHighlightColor}
      onClearQuestionHighlights={c.handleClearQuestionHighlights}
      onClearAllHighlights={c.handleClearAllHighlights}
      onAddHighlight={c.handleAddHighlight}
      onRequestRemoveHighlight={c.handleRequestRemoveHighlight}
      eliminatedByQuestion={c.eliminatedByQuestion}
      onToggleEliminateOption={c.handleToggleEliminateOption}
      scratchpadText={c.scratchpadText}
      onChangeScratchpad={c.setScratchpadText}
      isScratchpadOpen={c.isScratchpadOpen}
      onToggleScratchpad={() => c.setIsScratchpadOpen((v) => !v)}
      onSelectOption={c.handleSelectOption}
      onSelectTrueFalseSub={c.handleSelectTrueFalseSub}
      onCheckTrueFalseQuestion={c.handleCheckTrueFalseQuestion}
      onChangeShortAnswer={c.handleChangeShortAnswer}
      onCheckShortAnswerQuestion={c.handleCheckShortAnswerQuestion}
      onToggleMultiSelectOption={c.handleToggleMultiSelectOption}
      onCheckMultiSelectQuestion={c.handleCheckMultiSelectQuestion}
      onSelectDropdownMatchItem={c.handleSelectDropdownMatchItem}
      onCheckDropdownMatchQuestion={c.handleCheckDropdownMatchQuestion}
      onPauseAndExit={c.handlePauseAndExit}
      showSubmitConfirm={c.showSubmitConfirm}
      onChangeShowSubmitConfirm={c.setShowSubmitConfirm}
      submitting={c.submitting}
      onSubmitQuiz={c.submitQuiz}
      leaveBlockerState={c.leaveBlocker.state}
      onResetLeaveBlocker={() => c.leaveBlocker.reset?.()}
      onConfirmLeaveRoute={c.handleConfirmLeaveRoute}
    />
  );
};
