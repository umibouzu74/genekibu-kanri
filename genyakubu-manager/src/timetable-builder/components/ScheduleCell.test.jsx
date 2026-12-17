// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import ScheduleCell from './ScheduleCell';
import { printTeacherText } from '../utils/printHeader';
import { EMPTY_PLANNING, PlanningContext } from '../contexts/planningContextValue';
import { ProjectContext } from '../contexts/projectContextValue';
import { makeKey, makeNgKey } from '../utils/scheduleKey';

afterEach(cleanup);

// 必要最小限の context value。currentConfig は 2×2×2 (date×period×class) を
// 既定にする (矢印キーナビゲーションのテストで隣接セルが要るため)。
function defaultContext(overrides = {}) {
  return {
    project: {
      teachers: [
        { name: '堀上', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [] },
        { name: '田中', subjects: ['数学'], ngSlots: [], ngClasses: [], priorityClasses: [] },
        { name: '未定', subjects: ['英語', '数学'], ngSlots: [], ngClasses: [], priorityClasses: [] },
      ],
      subjectColors: { 英語: '#DBEAFE', 数学: '#FEE2E2' },
      combinedGroups: [],
      ...overrides.project,
    },
    currentSchedule: overrides.currentSchedule || {},
    currentConfig: {
      dates: [{ id: 1, label: '12/25(木)' }, { id: 2, label: '12/26(金)' }],
      periods: [{ id: 1, label: '1限' }, { id: 2, label: '2限' }],
      classes: [{ id: 1, label: '３S' }, { id: 2, label: '３A' }],
      subjectCounts: { 英語: 2, 数学: 2 },
      ...overrides.currentConfig,
    },
    commonSubjects: overrides.commonSubjects || ['英語', '数学'],
    analysis: {
      conflictMap: {},
      subjectOrders: {},
      dailySubjectMap: {},
      teacherDailyCounts: {},
      errorKeys: [],
      ...overrides.analysis,
    },
    handleAssign: vi.fn(),
    toggleLock: vi.fn(),
    ...overrides.contextOverrides,
  };
}

// ScheduleCell は <td> なので、テストでは <table><tbody><tr> でラップして
// render する必要がある (jsdom でも valid な DOM 構造を保つため)。
function renderCell({ dateId = 1, periodId = 1, classId = 1, isCompact = false, highlightTeacher = null, highlightSubject = null, isSelected = false, onCellSelect, contextOverrides = {}, planning = EMPTY_PLANNING, printOnly = false } = {}) {
  const ctx = defaultContext(contextOverrides);
  const utils = render(
    <PlanningContext.Provider value={planning}>
    <ProjectContext.Provider value={ctx}>
      <table><tbody><tr>
        <ScheduleCell
          dateId={dateId}
          periodId={periodId}
          classId={classId}
          isCompact={isCompact}
          onContextMenu={vi.fn()}
          onDragStart={vi.fn()}
          onDragOver={vi.fn()}
          onDragLeave={vi.fn()}
          onDrop={vi.fn()}
          onDragEnd={vi.fn()}
          isDragOver={false}
          isDragSource={false}
          highlightTeacher={highlightTeacher}
          highlightSubject={highlightSubject}
          isSelected={isSelected}
          onCellSelect={onCellSelect}
          printOnly={printOnly}
        />
      </tr></tbody></table>
    </ProjectContext.Provider>
    </PlanningContext.Provider>,
  );
  return { ...utils, ctx };
}

describe('ScheduleCell', () => {
  it('subject select の onChange で handleAssign("subject", ...) を呼ぶ', () => {
    const { ctx } = renderCell();
    const subjectSelect = document.getElementById('select-1-1-1-subject');
    fireEvent.change(subjectSelect, { target: { value: '英語' } });
    expect(ctx.handleAssign).toHaveBeenCalledWith(1, 1, 1, 'subject', '英語');
  });

  it('teacher select の onChange で handleAssign("teacher", ...) を呼ぶ', () => {
    const { ctx } = renderCell({
      contextOverrides: {
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語' } },
      },
    });
    const teacherSelect = document.getElementById('select-1-1-1-teacher');
    fireEvent.change(teacherSelect, { target: { value: '堀上' } });
    expect(ctx.handleAssign).toHaveBeenCalledWith(1, 1, 1, 'teacher', '堀上');
  });

  it('ロックボタンクリックで toggleLock が呼ばれる', () => {
    const { ctx } = renderCell();
    const lockBtn = screen.getByTitle(/ロック/);
    fireEvent.click(lockBtn);
    expect(ctx.toggleLock).toHaveBeenCalledWith(1, 1, 1);
  });

  it('locked=true なら 🔒 を表示', () => {
    renderCell({
      contextOverrides: {
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上', locked: true } },
      },
    });
    expect(screen.getByText('🔒')).toBeInTheDocument();
  });

  it('conflict セルは ⚠️ 重複 ラベルを表示', () => {
    renderCell({
      contextOverrides: {
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上' } },
        analysis: { conflictMap: { '12/25(木)-1限-堀上': true }, subjectOrders: {}, dailySubjectMap: {}, teacherDailyCounts: {}, errorKeys: [] },
      },
    });
    expect(screen.getAllByText(/⚠️\s*重複/).length).toBeGreaterThan(0);
  });

  it('NG slot の講師は option が disabled で "(NG)" 付き', () => {
    renderCell({
      contextOverrides: {
        project: {
          teachers: [
            { name: '堀上', subjects: ['英語'], ngSlots: [makeNgKey('12/25(木)', '1限')], ngClasses: [], priorityClasses: [] },
            { name: '未定', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [] },
          ],
          subjectColors: {},
          combinedGroups: [],
        },
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語' } },
      },
    });
    const teacherSelect = document.getElementById('select-1-1-1-teacher');
    const ngOption = Array.from(teacherSelect.options).find(o => o.value === '堀上');
    expect(ngOption.disabled).toBe(true);
    expect(ngOption.textContent).toContain('(NG)');
  });

  it('既に使われた科目 option は disabled', () => {
    renderCell({
      contextOverrides: {
        analysis: {
          conflictMap: {},
          subjectOrders: {},
          // ３S × 12/25 で 英語 が既に 1 つ使われている
          dailySubjectMap: { 'c1-d1-英語': 1 },
          teacherDailyCounts: {},
          errorKeys: [],
        },
      },
    });
    const subjectSelect = document.getElementById('select-1-1-1-subject');
    const usedOption = Array.from(subjectSelect.options).find(o => o.value === '英語');
    expect(usedOption.disabled).toBe(true);
  });

  it('ArrowDown で次の period の同 type にフォーカス遷移する', () => {
    // (1,1,1) を起点。ArrowDown で (1,2,1) に行く想定。subject select 同士。
    const { container } = renderCell();
    // 隣接 cell の subject select も DOM 上に必要 (focus 先)。
    const nextSelect = document.createElement('select');
    nextSelect.id = 'select-1-2-1-subject';
    container.appendChild(nextSelect);

    const subjectSelect = document.getElementById('select-1-1-1-subject');
    subjectSelect.focus();
    fireEvent.keyDown(subjectSelect, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(nextSelect);
  });

  it('ArrowRight で subject → teacher にフォーカス遷移する (同セル内)', () => {
    renderCell({
      contextOverrides: { currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語' } } },
    });
    const subjectSelect = document.getElementById('select-1-1-1-subject');
    const teacherSelect = document.getElementById('select-1-1-1-teacher');
    subjectSelect.focus();
    fireEvent.keyDown(subjectSelect, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(teacherSelect);
  });

  it('ArrowLeft: 行頭 (先頭クラスの subject) では行末 (末尾クラスの teacher) へ wrap する (E1b)', () => {
    const { container } = renderCell(); // (1,1,1) = 先頭クラス
    const wrapTarget = document.createElement('select');
    wrapTarget.id = 'select-1-1-2-teacher'; // 末尾クラス (id=2) の teacher
    container.appendChild(wrapTarget);
    const subjectSelect = document.getElementById('select-1-1-1-subject');
    subjectSelect.focus();
    fireEvent.keyDown(subjectSelect, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(wrapTarget);
  });

  it('ArrowRight: 行末 (末尾クラスの teacher) では行頭 (先頭クラスの subject) へ wrap する (E1b)', () => {
    // teacher select は subject がある時のみ描画されるので (1,1,2) に subject を与える
    const { container } = renderCell({
      classId: 2, // (1,1,2) = 末尾クラス
      contextOverrides: { currentSchedule: { [makeKey(1, 1, 2)]: { subject: '英語' } } },
    });
    const wrapTarget = document.createElement('select');
    wrapTarget.id = 'select-1-1-1-subject'; // 先頭クラス (id=1) の subject
    container.appendChild(wrapTarget);
    const teacherSelect = document.getElementById('select-1-1-2-teacher');
    teacherSelect.focus();
    fireEvent.keyDown(teacherSelect, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(wrapTarget);
  });

  it('config に entity 一致が無いと null を返す (config 削除直後の race 対策)', () => {
    const { container } = renderCell({ dateId: 999 });
    // 何も render されていないこと (table > tbody > tr の中身)
    expect(container.querySelector('td')).toBeNull();
  });

  // ─── a11y (D5a) ────────────────────────────────────────────────

  it('subject / teacher select に日付・時限・クラスを含む aria-label が付く', () => {
    renderCell();
    expect(document.getElementById('select-1-1-1-subject')).toHaveAttribute('aria-label', '12/25(木) 1限 ３S の科目');
    expect(document.getElementById('select-1-1-1-teacher')).toHaveAttribute('aria-label', '12/25(木) 1限 ３S の講師');
  });

  it('ロックボタンに aria-label と aria-pressed が付く (locked 状態を反映)', () => {
    renderCell({
      contextOverrides: {
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上', locked: true } },
      },
    });
    const lockBtn = screen.getByRole('button', { name: 'ロック解除' });
    expect(lockBtn).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('ScheduleCell — 矢印ナビと select ネイティブ操作 (F2b)', () => {
  it('素の矢印キーはセル間ナビとして preventDefault される', () => {
    renderCell();
    const select = document.getElementById('select-1-1-1-subject');
    const notPrevented = fireEvent.keyDown(select, { key: 'ArrowDown' });
    expect(notPrevented).toBe(false); // preventDefault 済み = ナビが乗っ取る
  });

  it('Alt+矢印 (ドロップダウンを開くネイティブ操作) は乗っ取らない', () => {
    renderCell();
    const select = document.getElementById('select-1-1-1-subject');
    expect(fireEvent.keyDown(select, { key: 'ArrowDown', altKey: true })).toBe(true);
    expect(fireEvent.keyDown(select, { key: 'ArrowUp', altKey: true })).toBe(true);
  });

  it('Ctrl / Meta 付きの矢印も素通しする', () => {
    renderCell();
    const select = document.getElementById('select-1-1-1-subject');
    expect(fireEvent.keyDown(select, { key: 'ArrowDown', ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(select, { key: 'ArrowLeft', metaKey: true })).toBe(true);
  });
});

describe('ScheduleCell — 講師ハイライト (L2a)', () => {
  const schedule = { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上' } };

  it('一致する講師のセルに data-teacher-highlight が付く', () => {
    const { container } = renderCell({
      highlightTeacher: '堀上',
      contextOverrides: { currentSchedule: schedule },
    });
    expect(container.querySelector('td[data-teacher-highlight]')).not.toBeNull();
  });

  it('一致しないセルは薄く表示され、ハイライトは付かない', () => {
    const { container } = renderCell({
      highlightTeacher: '田中',
      contextOverrides: { currentSchedule: schedule },
    });
    const td = container.querySelector('td');
    expect(td.hasAttribute('data-teacher-highlight')).toBe(false);
    expect(td.className).toContain('opacity-40');
  });

  it('highlightTeacher が null なら通常表示', () => {
    const { container } = renderCell({ contextOverrides: { currentSchedule: schedule } });
    const td = container.querySelector('td');
    expect(td.hasAttribute('data-teacher-highlight')).toBe(false);
    expect(td.className).not.toContain('opacity-40');
  });
});

describe('ScheduleCell — 教科の強調 (L2g)', () => {
  const schedule = {
    [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上' },
    [makeKey(1, 1, 2)]: { subject: '数学', teacher: '田中' },
  };

  it('科目が一致するセルを強調し、紙面用の目印 (data-highlight="match") を付ける', () => {
    renderCell({ highlightSubject: '英語', contextOverrides: { currentSchedule: schedule } });
    const td = document.getElementById('select-1-1-1-cell');
    expect(td.hasAttribute('data-subject-highlight')).toBe(true);
    expect(td.hasAttribute('data-teacher-highlight')).toBe(false);
    expect(td.getAttribute('data-highlight')).toBe('match');
    expect(td.className).toContain('ring-2');
    expect(td.className).not.toContain('opacity-40');
  });

  it('科目が違うセルは薄表示 (data-highlight="dim")', () => {
    renderCell({ classId: 2, highlightSubject: '英語', contextOverrides: { currentSchedule: schedule } });
    const td = document.getElementById('select-1-1-2-cell');
    expect(td.hasAttribute('data-subject-highlight')).toBe(false);
    expect(td.getAttribute('data-highlight')).toBe('dim');
    expect(td.className).toContain('opacity-40');
  });

  it('空セルも薄表示にする', () => {
    renderCell({ dateId: 2, highlightSubject: '英語', contextOverrides: { currentSchedule: schedule } });
    const td = document.getElementById('select-2-1-1-cell');
    expect(td.getAttribute('data-highlight')).toBe('dim');
    expect(td.className).toContain('opacity-40');
  });

  it('講師の強調も紙面用の目印を持つ (既存の data-teacher-highlight はそのまま)', () => {
    renderCell({ highlightTeacher: '堀上', contextOverrides: { currentSchedule: schedule } });
    const td = document.getElementById('select-1-1-1-cell');
    expect(td.hasAttribute('data-teacher-highlight')).toBe(true);
    expect(td.getAttribute('data-highlight')).toBe('match');
  });

  it('選択中のセルは画面では薄くしないが、紙面用の目印は強調どおり (紙に選択は写さない)', () => {
    renderCell({ classId: 2, isSelected: true, highlightSubject: '英語', contextOverrides: { currentSchedule: schedule } });
    const td = document.getElementById('select-1-1-2-cell');
    expect(td.className).not.toContain('opacity-40');
    expect(td.getAttribute('data-highlight')).toBe('dim');
  });

  it('強調なしなら目印を付けない', () => {
    renderCell({ contextOverrides: { currentSchedule: schedule } });
    const td = document.getElementById('select-1-1-1-cell');
    expect(td.hasAttribute('data-highlight')).toBe(false);
    expect(td.hasAttribute('data-subject-highlight')).toBe(false);
  });
});

describe('ScheduleCell — 紙面用の科目・講師の文字 (L2g)', () => {
  const planningWithUsual = {
    ...EMPTY_PLANNING,
    usual: { ...EMPTY_PLANNING.usual, hasLinks: true, forClass: (_tab, classId, subject) => (classId === 1 && subject === '英語' ? ['堀上'] : []) },
  };

  it('講師欄は「★ + 講師名」+ プルダウンの選んでいる項目と同じ「(その日N/M 他K)」(2026-12-01)', () => {
    renderCell({
      planning: planningWithUsual,
      contextOverrides: {
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上' } },
        analysis: { teacherDailyCounts: { [`12/25(木)-堀上`]: { current: 2, external: 1, total: 3 } } },
      },
    });
    const text = document.querySelector('.builder-print-teacher');
    expect(text.textContent).toBe('★堀上 (その日3/6 他1)');
    // 付記は一回り小さく出す別の要素 (幅が足りなければ名前の下へ送る)
    expect(text.querySelector('.builder-print-teacher-load').textContent).toBe('(その日3/6 他1)');
    // プルダウンで選ばれている項目と同じ文字 (印刷用に別の計算をしていない)
    const option = document.querySelector('#select-1-1-1-teacher option[value="堀上"]');
    expect(option.textContent).toBe('★堀上 (その日3/6 他1)');
  });

  it('紙面の付記に出勤可能調査の記号・移動の注意は出さない', () => {
    renderCell({
      planning: { ...planningWithUsual, travelCautions: new Map([['堀上', new Map([[makeNgKey('12/25(木)', '1限'), [{ kind: 'gap', hit: { gap: 40, minutes: 30, place: '亀井町', direction: 'toSession', session: { teacherName: '堀上', memo: '高校①' } } }]]])]]) },
      contextOverrides: {
        project: {
          teachers: [{ name: '堀上', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [], availability: { '12/25(木)': { '1限': 'ok' } } }],
          subjectColors: {},
          combinedGroups: [],
        },
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上' } },
        analysis: { teacherDailyCounts: { [`12/25(木)-堀上`]: { current: 2, external: 0, total: 2 } } },
      },
    });
    const option = document.querySelector('#select-1-1-1-teacher option[value="堀上"]');
    expect(option.textContent).toBe('★堀上 [移動40分] (○ その日2/6)');
    expect(document.querySelector('.builder-print-teacher').textContent).toBe('★堀上 (その日2/6)');
  });

  it('上限を超えて入っている講師は N > M のまま (入っている講師には「超過」を付けない。プルダウンと同じ)', () => {
    renderCell({
      contextOverrides: {
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上' } },
        analysis: { teacherDailyCounts: { [`12/25(木)-堀上`]: { current: 5, external: 3, total: 8 } } },
      },
    });
    expect(document.querySelector('.builder-print-teacher').textContent).toBe('堀上 (その日8/6 他3)');
    expect(document.querySelector('#select-1-1-1-teacher option[value="堀上"]').textContent).toBe('堀上 (その日8/6 他3)');
  });

  it('NG に当たっている講師・「未定」には数を付けない (プルダウンも数を出さない)', () => {
    renderCell({
      contextOverrides: {
        project: {
          teachers: [{ name: '堀上', subjects: ['英語'], ngSlots: [makeNgKey('12/25(木)', '1限')], ngClasses: [], priorityClasses: [] }],
          subjectColors: {},
          combinedGroups: [],
        },
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上' } },
        analysis: { teacherDailyCounts: { [`12/25(木)-堀上`]: { current: 2, external: 0, total: 2 } } },
      },
    });
    expect(document.querySelector('.builder-print-teacher').textContent).toBe('堀上');
    expect(document.querySelector('.builder-print-teacher-load')).toBeNull();
  });

  it('普段の担当でない講師は ★ なし、講師が空なら「-」', () => {
    renderCell({
      planning: planningWithUsual,
      contextOverrides: { currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '未定' } } },
    });
    expect(document.querySelector('.builder-print-teacher').textContent).toBe('未定');
    cleanup();
    renderCell({ contextOverrides: { currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語' } } } });
    expect(document.querySelector('.builder-print-teacher').textContent).toBe('-');
  });

  it('科目欄は科目名だけ (空なら「-」)。紙面では select を隠して文字を出す', () => {
    renderCell({ contextOverrides: { currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上' } } } });
    const subjectText = document.querySelector('.builder-print-subject');
    expect(subjectText.textContent).toBe('英語');
    // 画面では隠し、紙面だけで出す
    expect(subjectText.className).toContain('hidden');
    expect(subjectText.className).toContain('print:block');
    expect(document.querySelector('.builder-print-teacher').className).toContain('print:block');
    expect(document.getElementById('select-1-1-1-subject').className).toContain('print:hidden');
    expect(document.getElementById('select-1-1-1-teacher').className).toContain('print:hidden');
    cleanup();
    renderCell();
    expect(document.querySelector('.builder-print-subject').textContent).toBe('-');
  });

  it('printTeacherText: ★ は普段の担当のときだけ', () => {
    expect(printTeacherText('堀上', ['堀上', '石原'])).toBe('★堀上');
    expect(printTeacherText('田中', ['堀上'])).toBe('田中');
    expect(printTeacherText('', ['堀上'])).toBe('-');
    expect(printTeacherText(undefined, [])).toBe('-');
  });
});

describe('ScheduleCell — まとめて印刷の紙面用 (printOnly, L2h)', () => {
  it('プルダウンと id を描かず、紙面用の文字・強調の目印・回数は通常と同じ', () => {
    const schedule = { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上' } };
    const { container } = renderCell({
      printOnly: true,
      highlightSubject: '英語',
      contextOverrides: { currentSchedule: schedule, analysis: { subjectOrders: { [makeKey(1, 1, 1)]: 1 } } },
    });
    const td = container.querySelector('td');
    expect(container.querySelectorAll('select')).toHaveLength(0);
    expect(td.id).toBe('');
    expect(td.getAttribute('draggable')).toBe('false');
    expect(td.getAttribute('data-highlight')).toBe('match');
    expect(container.querySelector('.builder-print-subject').textContent).toBe('英語');
    // 紙面用の描画でもプルダウンと同じ「その日N/M」を付ける (まとめて印刷)
    expect(container.querySelector('.builder-print-teacher').textContent).toBe('堀上 (その日0/6)');
    expect(container.textContent).toContain('①');
  });
});

describe('ScheduleCell — ハイライトとドラッグの競合 (§M)', () => {
  it('isDragOver 中はハイライト ring より drag ring を優先する', () => {
    const { container } = render(
      <ProjectContext.Provider value={defaultContext({ currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上' } } })}>
        <table><tbody><tr>
          <ScheduleCell
            dateId={1} periodId={1} classId={1}
            isCompact={false}
            onContextMenu={vi.fn()} onDragStart={vi.fn()} onDragOver={vi.fn()}
            onDragLeave={vi.fn()} onDrop={vi.fn()} onDragEnd={vi.fn()}
            isDragOver={true}
            isDragSource={false}
            highlightTeacher="堀上"
          />
        </tr></tbody></table>
      </ProjectContext.Provider>,
    );
    const td = container.querySelector('td');
    // drag ring (bg-builder-info-soft 付き) が出て、ハイライト専用 ring 分岐は抑止される
    expect(td.className).toContain('bg-builder-info-soft');
    // data 属性 (一致マーカー) は維持
    expect(td.hasAttribute('data-teacher-highlight')).toBe(true);
  });
});

describe('ScheduleCell — 複数選択 (N2a)', () => {
  it('Ctrl+クリックで onCellSelect が呼ばれ、通常クリックでは呼ばれない', () => {
    const onCellSelect = vi.fn();
    renderCell({ onCellSelect });
    const td = document.getElementById('select-1-1-1-cell');
    fireEvent.click(td, { ctrlKey: true });
    expect(onCellSelect).toHaveBeenCalledWith(expect.anything(), makeKey(1, 1, 1));
    onCellSelect.mockClear();
    fireEvent.click(td);
    expect(onCellSelect).not.toHaveBeenCalled();
  });

  it('Shift+クリックでも onCellSelect が呼ばれる', () => {
    const onCellSelect = vi.fn();
    renderCell({ onCellSelect });
    fireEvent.click(document.getElementById('select-1-1-1-cell'), { shiftKey: true });
    expect(onCellSelect).toHaveBeenCalledTimes(1);
  });

  it('選択中は selection ring (ring-builder-primary) と data-selected が付く', () => {
    renderCell({ isSelected: true });
    const td = document.getElementById('select-1-1-1-cell');
    expect(td.className).toContain('ring-builder-primary');
    expect(td).toHaveAttribute('data-selected');
  });

  it('出勤可能調査: プルダウンに ○ / △ / ? を添え、× は (NG:調査) で選べない', () => {
    const availability = { '12/25(木)': { '1限': 'ok' } };
    renderCell({
      contextOverrides: {
        project: {
          teachers: [
            { name: '堀上', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [], availability },
            { name: '石原', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [],
              availability: { '12/25(木)': { '1限': 'maybe' } } },
            // 回答はあるがこのマスは未記入
            { name: '高松', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [],
              availability: { '12/26(金)': { '1限': 'ok' } } },
            // 回答の無い講師には何も添えない
            { name: '南條', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [] },
            { name: '片岡', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [],
              availability: { '12/25(木)': { '1限': 'ng' } } },
          ],
          subjectColors: {},
          combinedGroups: [],
        },
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語' } },
        analysis: {
          autoNgByTeacher: new Map([
            ['片岡', new Map([[makeNgKey('12/25(木)', '1限'), { sessions: [], availability: true }]])],
          ]),
          // 今の調査に回答済みの講師 (useAnalysis の answeredTeacherNames)
          surveyAnsweredTeachers: new Set(['堀上', '石原', '高松', '片岡']),
        },
      },
    });
    const options = Array.from(document.getElementById('select-1-1-1-teacher').options);
    const text = (name) => options.find(o => o.value === name).textContent;
    expect(text('堀上')).toBe('堀上 (○ その日0/6)');
    expect(text('石原')).toBe('石原 (△ その日0/6)');
    expect(text('高松')).toBe('高松 (? その日0/6)');
    expect(text('南條')).toBe('南條 (その日0/6)');
    expect(text('片岡')).toBe('片岡 (NG:調査)');
    expect(options.find(o => o.value === '片岡').disabled).toBe(true);
  });

  it('通常授業との重なり: プルダウンは (NG:通常) で選べない。入っているセルは NG設定違反', () => {
    const regular = [{ time: '19:55-20:55', label: '附中1 数学' }];
    const teachers = [
      { name: '堀上', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [] },
      { name: '片岡', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [] },
    ];
    const analysis = {
      autoNgByTeacher: new Map([
        ['片岡', new Map([[makeNgKey('12/25(木)', '1限'), { sessions: [], regular }]])],
      ]),
    };
    const { unmount } = renderCell({
      contextOverrides: {
        project: { teachers, subjectColors: {}, combinedGroups: [] },
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語' } },
        analysis,
      },
    });
    const options = Array.from(document.getElementById('select-1-1-1-teacher').options);
    const opt = options.find(o => o.value === '片岡');
    expect(opt.textContent).toBe('片岡 (NG:通常)');
    expect(opt.disabled).toBe(true);
    unmount();
    renderCell({
      contextOverrides: {
        project: { teachers, subjectColors: {}, combinedGroups: [] },
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '片岡' } },
        analysis,
      },
    });
    expect(document.body.textContent).toContain('NG設定違反');
  });

  it('講師プルダウンに「その日 n/上限 他N」を出し、入れると超える講師に「超過」を付ける (B6)', () => {
    renderCell({
      contextOverrides: {
        project: {
          teachers: [
            { name: '半田', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [] },
            { name: '堀上', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [], maxDailyHours: 4 },
          ],
          subjectColors: {},
          combinedGroups: [],
        },
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上' } },
        analysis: {
          teacherDailyCounts: {
            '12/25(木)-半田': { current: 4, external: 2, total: 6 },
            '12/25(木)-堀上': { current: 4, external: 0, total: 4 },
          },
        },
      },
    });
    const options = Array.from(document.getElementById('select-1-1-1-teacher').options);
    const text = (name) => options.find(o => o.value === name).textContent;
    expect(text('半田')).toBe('半田 (その日6/6 他2 超過)');
    // 入っている講師はこのセルを数え済みなので「超過」にしない (上限は講師ごと)
    expect(text('堀上')).toBe('堀上 (その日4/4)');
  });

  it('本体の通常授業があれば「通常n」を足す (数は N に足さず、他とは分ける。2026-12-17)', () => {
    // 1/14(木) 1限: 奥村は講習 0 コマだが 19:50 中2AB・20:45 中2C の通常授業がある。
    // 半田は講習 1 + 他学年 1 (予備校) + 通常授業 1
    const regularBusy = {
      奥村: {
        '12/25(木)': [
          { time: '19:50-20:40', label: '中2AB 英語' },
          { time: '20:45-21:35', label: '中2C 英語' },
        ],
      },
      半田: { '12/25(木)': [{ time: '19:50-20:40', label: '高1 英語', extra: true }] },
      // 不在は数えない (NG:不在 になるので数も出ない)
      堀上: { '12/25(木)': [{ time: '', label: '1/4〜1/22', absence: true }] },
    };
    renderCell({
      contextOverrides: {
        project: {
          teachers: [
            { name: '奥村', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [] },
            { name: '半田', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [],
              availability: { '12/25(木)': { '1限': 'ok' } } },
            { name: '堀上', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [] },
          ],
          subjectColors: {},
          combinedGroups: [],
        },
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '半田' } },
        analysis: {
          regularBusy,
          surveyAnsweredTeachers: new Set(['半田']),
          teacherDailyCounts: { '12/25(木)-半田': { current: 0, external: 1, total: 1 } },
        },
      },
      planning: { ...EMPTY_PLANNING, usual: { ...EMPTY_PLANNING.usual, forClass: () => ['半田'] } },
    });
    const options = Array.from(document.getElementById('select-1-1-1-teacher').options);
    const text = (name) => options.find(o => o.value === name).textContent;
    expect(text('奥村')).toBe('奥村 (その日0/6 通常2)');
    expect(text('半田')).toBe('★半田 (○ その日1/6 通常1 他1)');
    expect(text('堀上')).toBe('堀上 (その日0/6)');
    // 紙面の講師欄もプルダウンと同じ文字 (同じ teacherDayLoad)
    expect(document.querySelector('.builder-print-teacher').textContent).toBe('★半田 (その日1/6 通常1 他1)');
  });

  it('出勤可能調査: 前の季節の回答だけ残っている講師 (今の調査に未回答) には ? を付けない', () => {
    renderCell({
      contextOverrides: {
        project: {
          teachers: [
            { name: '高松', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [],
              availability: { '7/29(水)': { '1限': 'ng' } } },
          ],
          subjectColors: {},
          combinedGroups: [],
        },
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '高松' } },
        analysis: { surveyAnsweredTeachers: new Set() },
      },
    });
    const options = Array.from(document.getElementById('select-1-1-1-teacher').options);
    expect(options.find(o => o.value === '高松').textContent).toBe('高松 (その日0/6)');
    expect(screen.queryByTitle(/高松 はこの時間/)).toBeNull();
  });

  it('出勤可能調査: 割り当てた講師が △ のマスなら目印を出す', () => {
    renderCell({
      contextOverrides: {
        project: {
          teachers: [
            { name: '堀上', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [],
              availability: { '12/25(木)': { '1限': 'maybe' } } },
          ],
          subjectColors: {},
          combinedGroups: [],
        },
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '堀上' } },
      },
    });
    expect(screen.getByTitle(/堀上 はこの時間「△ 相談」/)).toHaveTextContent('△');
  });

  it('選択中はハイライトの薄表示 (opacity-40) より優先される', () => {
    renderCell({
      isSelected: true,
      highlightTeacher: '堀上',
      contextOverrides: {
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '田中' } },
      },
    });
    const td = document.getElementById('select-1-1-1-cell');
    expect(td.className).not.toContain('opacity-40');
  });
});

describe('ScheduleCell — 本校 ⇄ 亀井町の移動 (utils/travel)', () => {
  const teachers = [
    { name: '石原', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [] },
    { name: '半田', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [] },
    { name: '堀上', subjects: ['英語'], ngSlots: [], ngClasses: [], priorityClasses: [] },
  ];
  const k = makeNgKey('12/25(木)', '1限');
  const kamei = { id: 1, date: '12/25(木)', teacherName: '石原', memo: '高校①', startTime: '16:40', endTime: '18:10', place: '亀井町' };
  const analysis = {
    autoNgByTeacher: new Map([
      ['石原', new Map([[k, { sessions: [], travel: [{ session: kamei, place: '亀井町', direction: 'fromSession', gap: 20, minutes: 30 }] }]])],
    ]),
  };
  const back = { session: { ...kamei, teacherName: '半田', memo: '高校②', startTime: '18:20', endTime: '19:50' }, place: '亀井町', direction: 'fromSession', gap: 30, minutes: 30 };
  const planning = {
    ...EMPTY_PLANNING,
    travelCautions: new Map([['半田', new Map([[k, [{ kind: 'gap', hit: back }, { kind: 'return', hit: back }]]])]]),
  };

  it('候補: 移動が間に合わない講師は (NG:移動) で選べない、注意の講師は [移動30分・亀井町から戻り] を添えて選べる', () => {
    renderCell({
      planning,
      contextOverrides: {
        project: { teachers, subjectColors: {}, combinedGroups: [] },
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語' } },
        analysis,
      },
    });
    const options = Array.from(document.getElementById('select-1-1-1-teacher').options);
    const opt = (name) => options.find(o => o.value === name);
    expect(opt('石原').textContent).toBe('石原 (NG:移動)');
    expect(opt('石原').disabled).toBe(true);
    expect(opt('半田').textContent).toBe('半田 [移動30分・亀井町から戻り] (その日0/6)');
    expect(opt('半田').disabled).toBe(false);
    expect(opt('堀上').textContent).toBe('堀上 (その日0/6)');
  });

  it('セル: 注意の講師が入っていれば「移動30分・亀井町から戻り」を出す (違反の表示は出さない)', () => {
    renderCell({
      planning,
      contextOverrides: {
        project: { teachers, subjectColors: {}, combinedGroups: [] },
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '半田' } },
        analysis,
      },
    });
    expect(document.body.textContent).toContain('🚗 移動30分・亀井町から戻り');
    expect(document.body.textContent).not.toContain('NG設定違反');
  });

  it('セル: NG:移動の講師が入っていれば NG設定違反 (注意は出さない)', () => {
    renderCell({
      planning,
      contextOverrides: {
        project: { teachers, subjectColors: {}, combinedGroups: [] },
        currentSchedule: { [makeKey(1, 1, 1)]: { subject: '英語', teacher: '石原' } },
        analysis,
      },
    });
    expect(document.body.textContent).toContain('NG設定違反');
    expect(document.body.textContent).not.toContain('🚗');
  });
});
