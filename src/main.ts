import * as Diff from 'diff';
import './style.css';

// DOM要素の取得
const originalText = document.getElementById('originalText') as HTMLTextAreaElement;
const modifiedText = document.getElementById('modifiedText') as HTMLTextAreaElement;
const diffOutput = document.getElementById('diffOutput') as HTMLDivElement;
const diffMode = document.getElementById('diffMode') as HTMLSelectElement;

const swapBtn = document.getElementById('swapBtn') as HTMLButtonElement;
const swapBtnMobile = document.getElementById('swapBtnMobile') as HTMLButtonElement;
const clearOriginalBtn = document.getElementById('clearOriginalBtn') as HTMLButtonElement;
const clearModifiedBtn = document.getElementById('clearModifiedBtn') as HTMLButtonElement;
const sampleBtn = document.getElementById('sampleBtn') as HTMLButtonElement;
const copyBtn = document.getElementById('copyBtn') as HTMLButtonElement;
const toast = document.getElementById('toast') as HTMLDivElement;
const changeMenu = document.getElementById('changeMenu') as HTMLDivElement;
const acceptBtn = document.getElementById('acceptBtn') as HTMLButtonElement;
const rejectBtn = document.getElementById('rejectBtn') as HTMLButtonElement;
const undoBtn = document.getElementById('undoBtn') as HTMLButtonElement;
const strikeToggle = document.getElementById('strikeToggle') as HTMLInputElement;

type DiffPart = { value: string; added?: boolean; removed?: boolean };
type Decision = 'pending' | 'accepted' | 'rejected';
type ChangeSegment = { type: 'change'; removed: string; added: string; decision: Decision };
type Segment = { type: 'normal'; value: string } | ChangeSegment;

// 最新の差分結果と、変更箇所ごとの判断
let segments: Segment[] = [];
// メニューを開いている変更箇所
let activeIndex: number | null = null;

// マークダウン用に差分テキストを整形（追加部分を**、削除部分を~~で囲む。改行や空白は考慮する）
function formatMarkdownPart(value: string, tag: string): string {
    return value.split('\n').map(line => {
        if (!line) {
            return line;
        }
        const match = line.match(/^(\s*)(.*?)(\s*)$/);
        if (match) {
            const [, leading, content, trailing] = match;
            if (content) {
                return `${leading}${tag}${content}${tag}${trailing}`;
            }
        }
        return line;
    }).join('\n');
}

// 比較処理メイン関数
function updateDiff(): void {
    if (!originalText || !modifiedText || !diffOutput || !diffMode) {
        return;
    }

    const text1 = originalText.value;
    const text2 = modifiedText.value;
    const mode = diffMode.value;

    // 両方が空の場合はリセット
    if (!text1 && !text2) {
        closeChangeMenu();
        diffOutput.innerHTML = '<span class="diff-placeholder">ここに比較結果が表示されます</span>';
        segments = [];
        return;
    }

    let diffResults: DiffPart[] = [];

    // jsdiffライブラリを使用して差分を計算
    if (mode === 'chars') {
        diffResults = Diff.diffChars(text1, text2);
    } else if (mode === 'words') {
        if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
            const segmenter = new (Intl as any).Segmenter(undefined, { granularity: 'word' });
            const tokenize = (text: string) => Array.from(segmenter.segment(text), (s: any) => s.segment as string);
            const tokens1 = tokenize(text1);
            const tokens2 = tokenize(text2);
            diffResults = Diff.diffArrays(tokens1, tokens2).map(part => ({
                value: part.value.join(''),
                added: part.added,
                removed: part.removed
            }));
        } else {
            diffResults = Diff.diffWords(text1, text2);
        }
    } else if (mode === 'lines') {
        diffResults = Diff.diffLines(text1, text2);
    }

    segments = buildSegments(diffResults);
    renderDiff();
}

// 連続する削除と追加を1つの変更箇所にまとめる
function buildSegments(parts: DiffPart[]): Segment[] {
    const result: Segment[] = [];
    let change: ChangeSegment | null = null;

    parts.forEach((part) => {
        if (!part.added && !part.removed) {
            change = null;
            result.push({ type: 'normal', value: part.value });
            return;
        }
        if (!change) {
            change = { type: 'change', removed: '', added: '', decision: 'pending' };
            result.push(change);
        }
        if (part.added) {
            change.added += part.value;
        } else {
            change.removed += part.value;
        }
    });

    return result;
}

// 判断済みの変更箇所で採用されたテキスト
function getKeptText(change: ChangeSegment): string {
    return change.decision === 'rejected' ? change.removed : change.added;
}

function createSpan(className: string, text: string): HTMLSpanElement {
    const span = document.createElement('span');
    span.className = className;
    // 改行や空白をそのまま表示するために textContent を使用
    span.textContent = text;
    return span;
}

function createChangeElement(change: ChangeSegment, index: number): HTMLSpanElement {
    const element = createSpan(`diff-change is-${change.decision}`, '');
    element.dataset.index = String(index);
    element.tabIndex = 0;
    element.setAttribute('role', 'button');
    element.setAttribute('aria-haspopup', 'true');

    if (change.decision === 'pending') {
        if (change.removed) {
            element.appendChild(createSpan('diff-removed', change.removed));
        }
        if (change.added) {
            element.appendChild(createSpan('diff-added', change.added));
        }
        element.setAttribute('aria-label', `未判断の変更 削除「${change.removed}」 追加「${change.added}」`);
        return element;
    }

    const kept = getKeptText(change);
    // 採用結果が空白だけだと見えず、判断を取り消せなくなるため目印を置く
    if (!kept.trim()) {
        element.appendChild(createSpan('diff-marker', ''));
    }
    element.appendChild(createSpan('diff-kept', kept));
    const label = change.decision === 'accepted' ? '承認済み' : '却下済み';
    element.setAttribute('aria-label', `${label}の変更「${kept}」`);
    return element;
}

function renderDiff(): void {
    closeChangeMenu();

    // DocumentFragmentを使ってパフォーマンス向上
    const fragment = document.createDocumentFragment();
    segments.forEach((segment, index) => {
        fragment.appendChild(
            segment.type === 'normal'
                ? createSpan('diff-normal', segment.value)
                : createChangeElement(segment, index)
        );
    });

    diffOutput.replaceChildren(fragment);
}

// 変更箇所の判断を記録し、変更後テキストを組み立て直す
function decideChange(index: number, decision: Decision): void {
    const segment = segments[index];
    if (!segment || segment.type !== 'change') {
        return;
    }

    segment.decision = decision;
    // 差分を再計算すると判断を取り消せなくなるため、ここでは updateDiff を呼ばない
    modifiedText.value = segments
        .map((item) => (item.type === 'normal' ? item.value : getKeptText(item)))
        .join('');
    renderDiff();
    diffOutput.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus({ preventScroll: true });
}

function openChangeMenu(element: HTMLElement, pointerY?: number): void {
    const index = Number(element.dataset.index);
    const segment = segments[index];
    if (!segment || segment.type !== 'change') {
        return;
    }

    closeChangeMenu();
    activeIndex = index;
    element.classList.add('is-active');

    const isPending = segment.decision === 'pending';
    acceptBtn.hidden = !isPending;
    rejectBtn.hidden = !isPending;
    undoBtn.hidden = isPending;
    changeMenu.hidden = false;

    // 複数行にまたがる変更では、クリックした行の近くに出す
    const rects = Array.from(element.getClientRects());
    const rect =
        rects.find((r) => pointerY !== undefined && pointerY >= r.top && pointerY <= r.bottom) ??
        rects[0] ??
        element.getBoundingClientRect();
    const margin = 8;
    const maxLeft = document.documentElement.clientWidth - changeMenu.offsetWidth - margin;
    const left = Math.max(margin, Math.min(rect.left, maxLeft));
    const above = rect.top - changeMenu.offsetHeight - 4;
    const top = above >= margin ? above : rect.bottom + 4;
    changeMenu.style.left = `${left + window.scrollX}px`;
    changeMenu.style.top = `${top + window.scrollY}px`;
}

function closeChangeMenu(): void {
    changeMenu.hidden = true;
    activeIndex = null;
    diffOutput.querySelector('.is-active')?.classList.remove('is-active');
}

function findChangeElement(target: EventTarget | null): HTMLElement | null {
    return target instanceof Element ? target.closest<HTMLElement>('.diff-change') : null;
}

diffOutput.addEventListener('click', (event) => {
    const element = findChangeElement(event.target);
    // テキスト選択のドラッグでは開かない
    if (element && window.getSelection()?.isCollapsed !== false) {
        openChangeMenu(element, event.clientY);
    }
});

diffOutput.addEventListener('keydown', (event) => {
    const element = findChangeElement(event.target);
    if (element && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        openChangeMenu(element);
        changeMenu.querySelector<HTMLButtonElement>('button:not([hidden])')?.focus({ preventScroll: true });
    }
});

document.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Node && !changeMenu.contains(event.target)) {
        closeChangeMenu();
    }
});

document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && activeIndex !== null) {
        const index = activeIndex;
        closeChangeMenu();
        diffOutput.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus({ preventScroll: true });
    }
});

window.addEventListener('resize', closeChangeMenu);

const menuActions: [HTMLButtonElement, Decision][] = [
    [acceptBtn, 'accepted'],
    [rejectBtn, 'rejected'],
    [undoBtn, 'pending']
];
menuActions.forEach(([button, decision]) => {
    button.addEventListener('click', () => {
        if (activeIndex !== null) {
            decideChange(activeIndex, decision);
        }
    });
});

// 取り消し線の表示設定
const STRIKE_KEY = 'text-diff-tool:strikethrough';

function applyStrikethrough(): void {
    diffOutput.classList.toggle('no-strike', !strikeToggle.checked);
}

strikeToggle.checked = localStorage.getItem(STRIKE_KEY) !== 'off';
applyStrikethrough();
strikeToggle.addEventListener('change', () => {
    localStorage.setItem(STRIKE_KEY, strikeToggle.checked ? 'on' : 'off');
    applyStrikethrough();
});

// イベントリスナーの設定
if (originalText && modifiedText && diffMode) {
    // inputイベントでリアルタイム更新
    originalText.addEventListener('input', updateDiff);
    modifiedText.addEventListener('input', updateDiff);
    diffMode.addEventListener('change', updateDiff);
}

// テキスト入れ替え機能
function swapTexts(): void {
    if (originalText && modifiedText) {
        const temp = originalText.value;
        originalText.value = modifiedText.value;
        modifiedText.value = temp;
        updateDiff();
    }
}

if (swapBtn) {
    swapBtn.addEventListener('click', swapTexts);
}
if (swapBtnMobile) {
    swapBtnMobile.addEventListener('click', swapTexts);
}

// クリア機能
if (clearOriginalBtn && originalText) {
    clearOriginalBtn.addEventListener('click', () => {
        originalText.value = '';
        updateDiff();
        originalText.focus();
    });
}
if (clearModifiedBtn && modifiedText) {
    clearModifiedBtn.addEventListener('click', () => {
        modifiedText.value = '';
        updateDiff();
        modifiedText.focus();
    });
}

// サンプルテキスト入力機能
if (sampleBtn && originalText && modifiedText) {
    sampleBtn.addEventListener('click', () => {
        originalText.value = "吾輩は猫である。名前はまだ無い。\nどこで生れたかとんと見当がつかぬ。\n何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記憶している。\n\nThe quick brown fox jumps over the lazy dog.";
        modifiedText.value = "吾輩は犬である。名前はポチという。\nどこで生れたかとんと見当がつかぬ。\n何でも明るいぽかぽかした所でワンワン吠えていた事だけは記憶している。\n\nThe fast brown fox jumps over a lazy dog.";
        updateDiff();
    });
}

// トースト通知を表示する関数
function showToast(message: string): void {
    if (toast) {
        toast.textContent = message;
        toast.classList.add('show');

        // 3秒後に非表示
        setTimeout(() => {
            toast.classList.remove('show');
        }, 3000);
    }
}

// 判断済みの変更は通常のテキスト、未判断の変更は差分として書き出す
function getCopyParts(): DiffPart[] {
    return segments
        .flatMap((segment): DiffPart[] => {
            if (segment.type === 'normal') {
                return [{ value: segment.value }];
            }
            if (segment.decision !== 'pending') {
                return [{ value: getKeptText(segment) }];
            }
            return [
                { value: segment.removed, removed: true },
                { value: segment.added, added: true }
            ];
        })
        .filter((part) => part.value);
}

// クリップボードへのコピー機能
if (copyBtn && diffOutput) {
    copyBtn.addEventListener('click', () => {
        const copyParts = getCopyParts();
        if (copyParts.length === 0) {
            return;
        }

        let markdownText = '';
        const noSpaceBeforeRegex = /[\s.,;:!?。、！？（｛［「『]$/;
        const noSpaceAfterRegex = /^[\s.,;:!?。、！？）｝］）」』]/;

        copyParts.forEach((part, index) => {
            if (part.added || part.removed) {
                const tag = part.added ? '**' : '~~';
                const formattedContent = formatMarkdownPart(part.value, tag);

                // 前にスペース、改行、または特定の開始記号（括弧など）がない場合はスペースを入れる
                const needsSpaceBefore = markdownText.length > 0 && !noSpaceBeforeRegex.test(markdownText);
                
                // 次にスペース、改行、または特定の終了記号・句読点がない場合はスペースを入れる
                const nextPart = index < copyParts.length - 1 ? copyParts[index + 1] : null;
                const needsSpaceAfter = nextPart && !noSpaceAfterRegex.test(nextPart.value);

                markdownText += (needsSpaceBefore ? ' ' : '') + formattedContent + (needsSpaceAfter ? ' ' : '');
            } else {
                markdownText += part.value;
            }
        });

        if (!markdownText) {
            return;
        }

        // テキストをクリップボードにコピー
        const textArea = document.createElement("textarea");
        textArea.value = markdownText;
        document.body.appendChild(textArea);
        textArea.select();

        try {
            document.execCommand('copy');
            showToast("結果をコピーしました！");
        } catch (err) {
            console.error('Copy failed', err);
            showToast("コピーに失敗しました");
        }

        document.body.removeChild(textArea);
    });
}

// 初期化時に一度実行(空の状態を描画)
updateDiff();
