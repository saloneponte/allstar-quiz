const socket = io();

// ===== 要素取得 =====
const questionList = document.getElementById('question-list');
const questionForm = document.getElementById('question-form');
const selectQuestion = document.getElementById('select-question');
const playerCountEl = document.getElementById('player-count');
const phaseEl = document.getElementById('game-phase');

const btnStart = document.getElementById('btn-start');
const btnResult = document.getElementById('btn-result');
const btnRanking = document.getElementById('btn-ranking');
const btnNext = document.getElementById('btn-next');

let questions = [];
let currentPhase = 'waiting';

// 画像URL一時保持
let pendingImages = { main: null, a: null, b: null, c: null, d: null };

// ===== 初期化 =====
loadSettings();
loadQuestions();
loadPlayers();
setupImageInputs();

// ===== 設定管理 =====
async function loadSettings() {
    try {
        const res = await fetch('/api/settings');
        const settings = await res.json();
        document.getElementById('setting-title').value = settings.title || '';
        document.getElementById('setting-cover').value = settings.cover_pattern || 'default';
    } catch (e) {
        console.error('Failed to load settings', e);
    }
}

document.getElementById('save-settings-btn').addEventListener('click', async () => {
    const title = document.getElementById('setting-title').value;
    const cover = document.getElementById('setting-cover').value;

    try {
        await fetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title, cover_pattern: cover }),
        });
        alert('設定を保存しました');
    } catch (e) {
        alert('設定保存に失敗しました');
    }
});

// ===== 画像アップロード =====
function setupImageInputs() {
    ['main', 'a', 'b', 'c', 'd'].forEach(key => {
        const input = document.getElementById(`q-img-${key}`);
        const preview = document.getElementById(`q-img-preview-${key}`);
        const clearBtn = document.getElementById(`q-img-clear-${key}`);

        input.addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const formData = new FormData();
            formData.append('image', file);

            try {
                const res = await fetch('/api/upload', { method: 'POST', body: formData });
                const data = await res.json();
                if (data.url) {
                    pendingImages[key] = data.url;
                    preview.innerHTML = `<img src="${data.url}" alt="プレビュー">`;
                    clearBtn.style.display = 'inline-block';
                }
            } catch (err) {
                alert('画像アップロードに失敗しました');
            }
        });

        clearBtn.addEventListener('click', () => {
            pendingImages[key] = null;
            preview.innerHTML = '';
            input.value = '';
            clearBtn.style.display = 'none';
        });
    });
}

// ===== 問題CRUD =====
async function loadQuestions() {
    const res = await fetch('/api/questions');
    questions = await res.json();
    renderQuestionList();
    renderQuestionSelect();
}

function renderQuestionList() {
    if (questions.length === 0) {
        questionList.innerHTML = '<div class="card" style="text-align:center;color:var(--text-dim);">問題がまだありません。「＋ 問題追加」で追加してください。</div>';
        return;
    }

    questionList.innerHTML = questions.map((q, i) => {
        const hasImgs = q.image || q.image_a || q.image_b || q.image_c || q.image_d;
        const imgBadge = hasImgs ? '<span class="q-img-badge">🖼</span>' : '';
        const pointsBadge = (q.points && q.points > 1) ? `<span class="badge" style="background:#f59e0b;color:#fff;">${q.points}pt</span>` : '';

        return `
    <div class="question-item">
      <div class="q-number">${i + 1}</div>
      <div class="q-info">
        <div class="q-text">${escapeHtml(q.text)}</div>
        <div class="q-meta">
          <span class="q-correct-badge q-correct-${q.correct_answer}">正解: ${q.correct_answer}</span>
          ${imgBadge}
          ${pointsBadge}
          ${q.time_limit}秒
        </div>
      </div>
      <div class="q-actions">
        <button class="btn btn-ghost btn-sm" onclick="editQuestion(${q.id})">✏️</button>
        <button class="btn btn-danger btn-sm" onclick="deleteQuestion(${q.id})">🗑</button>
      </div>
    </div>
  `;
    }).join('');
}

function renderQuestionSelect() {
    selectQuestion.innerHTML = questions.map((q, i) =>
        `<option value="${q.id}">Q${i + 1}: ${q.text.substring(0, 40)}${q.text.length > 40 ? '...' : ''}</option>`
    ).join('');
}

// フォーム表示
document.getElementById('add-question-btn').addEventListener('click', () => {
    document.getElementById('form-title').textContent = '問題追加';
    document.getElementById('edit-id').value = '';
    clearForm();
    questionForm.style.display = 'block';
    questionForm.scrollIntoView({ behavior: 'smooth' });
});

document.getElementById('cancel-question-btn').addEventListener('click', () => {
    questionForm.style.display = 'none';
});

function clearForm() {
    document.getElementById('q-text').value = '';
    document.getElementById('q-a').value = '';
    document.getElementById('q-b').value = '';
    document.getElementById('q-c').value = '';
    document.getElementById('q-d').value = '';
    document.getElementById('q-correct').value = 'A';
    document.getElementById('q-time').value = '10';
    document.getElementById('q-points').value = '1';

    // 画像クリア
    ['main', 'a', 'b', 'c', 'd'].forEach(key => {
        pendingImages[key] = null;
        document.getElementById(`q-img-${key}`).value = '';
        document.getElementById(`q-img-preview-${key}`).innerHTML = '';
        document.getElementById(`q-img-clear-${key}`).style.display = 'none';
    });
}

// 保存
document.getElementById('save-question-btn').addEventListener('click', async () => {
    const editId = document.getElementById('edit-id').value;
    const data = {
        text: document.getElementById('q-text').value.trim(),
        choice_a: document.getElementById('q-a').value.trim(),
        choice_b: document.getElementById('q-b').value.trim(),
        choice_c: document.getElementById('q-c').value.trim(),
        choice_d: document.getElementById('q-d').value.trim(),
        correct_answer: document.getElementById('q-correct').value,
        time_limit: parseInt(document.getElementById('q-time').value) || 10,
        points: parseInt(document.getElementById('q-points').value) || 1,
        image: pendingImages.main,
        image_a: pendingImages.a,
        image_b: pendingImages.b,
        image_c: pendingImages.c,
        image_d: pendingImages.d,
    };

    if (!data.text || !data.choice_a || !data.choice_b || !data.choice_c || !data.choice_d) {
        alert('全ての項目を入力してください');
        return;
    }

    if (editId) {
        await fetch(`/api/questions/${editId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
    } else {
        await fetch('/api/questions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
        });
    }

    questionForm.style.display = 'none';
    loadQuestions();
});

// 編集
window.editQuestion = function (id) {
    const q = questions.find(q => q.id === id);
    if (!q) return;

    document.getElementById('form-title').textContent = '問題編集';
    document.getElementById('edit-id').value = q.id;
    document.getElementById('q-text').value = q.text;
    document.getElementById('q-a').value = q.choice_a;
    document.getElementById('q-b').value = q.choice_b;
    document.getElementById('q-c').value = q.choice_c;
    document.getElementById('q-d').value = q.choice_d;
    document.getElementById('q-correct').value = q.correct_answer;
    document.getElementById('q-time').value = q.time_limit;
    document.getElementById('q-points').value = q.points || 1;

    // 画像プリセット
    const imageMap = {
        main: q.image,
        a: q.image_a,
        b: q.image_b,
        c: q.image_c,
        d: q.image_d
    };

    ['main', 'a', 'b', 'c', 'd'].forEach(key => {
        const imageUrl = imageMap[key];
        const preview = document.getElementById(`q-img-preview-${key}`);
        const clearBtn = document.getElementById(`q-img-clear-${key}`);

        if (imageUrl) {
            pendingImages[key] = imageUrl;
            preview.innerHTML = `<img src="${imageUrl}" alt="プレビュー">`;
            clearBtn.style.display = 'inline-block';
        } else {
            pendingImages[key] = null;
            preview.innerHTML = '';
            clearBtn.style.display = 'none';
        }
        document.getElementById(`q-img-${key}`).value = '';
    });

    questionForm.style.display = 'block';
    questionForm.scrollIntoView({ behavior: 'smooth' });
};

// 削除
window.deleteQuestion = async function (id) {
    if (!confirm('この問題を削除しますか？')) return;
    await fetch(`/api/questions/${id}`, { method: 'DELETE' });
    loadQuestions();
};

// ===== プレイヤー管理 =====
async function loadPlayers() {
    const res = await fetch('/api/players');
    const players = await res.json();
    playerCountEl.textContent = `参加者: ${players.length}人`;
}

socket.on('player-joined', (data) => {
    playerCountEl.textContent = `参加者: ${data.playerCount}人`;
});

// ===== QRコード =====
document.getElementById('show-qr-btn').addEventListener('click', async () => {
    const res = await fetch('/api/qrcode');
    const data = await res.json();
    document.getElementById('qr-image').src = data.qrDataUrl;
    document.getElementById('qr-url').textContent = data.url;
    document.getElementById('qr-modal').classList.add('active');
});

document.getElementById('qr-close').addEventListener('click', () => {
    document.getElementById('qr-modal').classList.remove('active');
});

document.getElementById('qr-modal').addEventListener('click', (e) => {
    if (e.target === e.currentTarget) {
        e.currentTarget.classList.remove('active');
    }
});

// ===== クイズ進行制御 =====
function updatePhase(phase) {
    currentPhase = phase;
    phaseEl.textContent = {
        waiting: '待機中',
        question: '出題中',
        result: '結果表示中',
        ranking: 'ランキング表示中',
    }[phase] || phase;

    phaseEl.className = 'phase-badge phase-' + phase;

    btnStart.disabled = phase !== 'waiting';
    btnResult.disabled = phase !== 'question';
    btnRanking.disabled = phase !== 'result';
    btnNext.disabled = phase === 'waiting';

    const progressEl = document.getElementById('answer-progress');
    progressEl.style.display = phase === 'question' ? 'block' : 'none';

    // 当日正解指定用UI
    const manualRow = document.getElementById('manual-answer-row');
    manualRow.style.display = phase === 'question' ? 'flex' : 'none';
    if (phase !== 'question') document.getElementById('manual-answer').value = '';
}

btnStart.addEventListener('click', () => {
    const questionId = parseInt(selectQuestion.value);
    if (!questionId) return;
    socket.emit('start-question', { questionId });
    updatePhase('question');
});

btnResult.addEventListener('click', () => {
    const questionId = parseInt(selectQuestion.value);
    const manualAnswer = document.getElementById('manual-answer').value;
    socket.emit('show-result', { questionId, manualAnswer });
    updatePhase('result');
});

btnRanking.addEventListener('click', () => {
    const questionId = parseInt(selectQuestion.value);
    socket.emit('show-ranking', { questionId });
    updatePhase('ranking');
});

btnNext.addEventListener('click', () => {
    socket.emit('back-to-waiting');
    updatePhase('waiting');
});

// 回答進捗
socket.on('answer-count-update', (data) => {
    const pct = data.total > 0 ? (data.answered / data.total * 100) : 0;
    document.getElementById('progress-fill').style.width = pct + '%';
    document.getElementById('progress-text').textContent = `${data.answered} / ${data.total} 回答済み`;
});

// ===== リセット =====
document.getElementById('reset-btn').addEventListener('click', async () => {
    if (!confirm('全てのデータ（参加者・回答）をリセットしますか？\n問題は保持されます。')) return;
    await fetch('/api/reset', { method: 'POST' });
    updatePhase('waiting');
    loadPlayers();
});

// ===== ユーティリティ =====
function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}
