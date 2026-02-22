const socket = io();

// ===== 状態管理 =====
let playerId = localStorage.getItem('quizPlayerId');
let playerName = localStorage.getItem('quizPlayerName');
let currentQuestionId = null;
let timerInterval = null;
let myAnswer = null;

// ===== 画面切替 =====
function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById(screenId).classList.add('active');
}

// ===== 初期化 =====
if (playerId && playerName) {
    // 再接続: 既存プレイヤーとして復帰
    fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: playerName, playerId }),
    })
        .then(r => r.json())
        .then(data => {
            document.getElementById('player-display-name').textContent = data.name;
            showScreen('waiting-screen');
        })
        .catch(() => {
            localStorage.clear();
            showScreen('register-screen');
        });
} else {
    showScreen('register-screen');
}

// ===== 登録 =====
document.getElementById('register-btn').addEventListener('click', register);
document.getElementById('player-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') register();
});

function register() {
    const name = document.getElementById('player-name').value.trim();
    if (!name) {
        document.getElementById('player-name').style.borderColor = 'var(--accent-red)';
        return;
    }

    fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
    })
        .then(r => r.json())
        .then(data => {
            if (data.error) {
                alert(data.error);
                return;
            }
            playerId = data.id;
            playerName = data.name;
            localStorage.setItem('quizPlayerId', playerId);
            localStorage.setItem('quizPlayerName', playerName);
            document.getElementById('player-display-name').textContent = playerName;
            showScreen('waiting-screen');
        });
}

// ===== Socket.IO イベント =====

// 設定反映
socket.on('settings-update', (settings) => {
    // タイトル反映
    const titleEl = document.getElementById('app-title');
    const subEl = document.getElementById('app-subtitle');

    if (titleEl) titleEl.innerHTML = (settings.title || 'オールスター<br>感謝祭').replace(/\n/g, '<br>');
    if (subEl && settings.subtitle) subEl.textContent = settings.subtitle;

    // 表紙パターン反映
    document.body.className = '';
    if (settings.cover_pattern && settings.cover_pattern !== 'default') {
        document.body.classList.add(`pattern-${settings.cover_pattern}`);
    }
});

// 問題開始
socket.on('question-start', (data) => {
    currentQuestionId = data.questionId;
    myAnswer = null;

    document.getElementById('question-text').textContent = data.text;
    document.getElementById('choice-a-text').textContent = data.choices.A;
    document.getElementById('choice-b-text').textContent = data.choices.B;
    document.getElementById('choice-c-text').textContent = data.choices.C;
    document.getElementById('choice-d-text').textContent = data.choices.D;

    // 画像処理
    ['A', 'B', 'C', 'D'].forEach(c => {
        const imgEl = document.getElementById('choice-img-' + c.toLowerCase());
        if (data.images && data.images[c]) {
            imgEl.src = data.images[c];
            imgEl.style.display = 'block';
        } else {
            imgEl.style.display = 'none';
            imgEl.src = '';
        }
    });

    // ボタンリセット
    document.querySelectorAll('.choice-btn').forEach(btn => {
        btn.disabled = false;
        btn.classList.remove('selected');
    });

    // ライブ投票セクションリセット
    document.getElementById('live-vote-section').style.display = 'none';

    showScreen('question-screen');
    startTimer(data.timeLimit);
});

// タイマー
function startTimer(seconds) {
    if (timerInterval) clearInterval(timerInterval);
    const fill = document.getElementById('timer-fill');
    fill.classList.remove('danger');
    const startTime = Date.now();
    const duration = seconds * 1000;

    timerInterval = setInterval(() => {
        const elapsed = Date.now() - startTime;
        const remaining = Math.max(0, 1 - elapsed / duration);
        fill.style.width = (remaining * 100) + '%';

        if (remaining < 0.25) {
            fill.classList.add('danger');
        }

        if (remaining <= 0) {
            clearInterval(timerInterval);
            // 時間切れ → 回答済み画面表示
            if (!myAnswer) {
                document.getElementById('answered-icon').textContent = '⏰';
                document.getElementById('answered-text').textContent = '時間切れ！';
                showScreen('answered-screen');
            }
        }
    }, 50);
}

// 回答送信
document.querySelectorAll('.choice-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        if (myAnswer) return;
        myAnswer = btn.dataset.answer;

        btn.classList.add('selected');
        document.querySelectorAll('.choice-btn').forEach(b => b.disabled = true);

        socket.emit('submit-answer', {
            playerId,
            questionId: currentQuestionId,
            answer: myAnswer,
        });
    });
});

// 回答受付確認
socket.on('answer-accepted', () => {
    document.getElementById('answered-icon').textContent = '✓';
    document.getElementById('answered-text').textContent = '回答を送信しました';
    document.getElementById('live-vote-section').style.display = 'block';
    showScreen('answered-screen');
});

// リアルタイム投票分布更新（参加者端末）
socket.on('vote-distribution-update', (data) => {
    if (!myAnswer) return; // 未回答は表示しない

    const dist = data.distribution;
    ['A', 'B', 'C', 'D'].forEach(c => {
        const fillEl = document.getElementById('live-fill-' + c.toLowerCase());
        const pctEl = document.getElementById('live-pct-' + c.toLowerCase());
        fillEl.style.width = dist.percentages[c] + '%';
        pctEl.textContent = dist.percentages[c] + '%';
    });
});

// 結果表示
socket.on('result-show', (data) => {
    if (timerInterval) clearInterval(timerInterval);

    const icon = document.getElementById('result-icon');
    const title = document.getElementById('result-title');
    const detail = document.getElementById('result-detail');

    const correctLabel = data.choices[data.correctAnswer];

    if (myAnswer === data.correctAnswer) {
        icon.textContent = '🎉';
        title.textContent = '正解！';
        title.className = 'correct';
    } else if (myAnswer) {
        icon.textContent = '😢';
        title.textContent = '不正解...';
        title.className = 'incorrect';
    } else {
        icon.textContent = '⏰';
        title.textContent = '時間切れ';
        title.className = 'incorrect';
    }

    detail.textContent = `正解は ${data.correctAnswer}: ${correctLabel}`;
    showScreen('result-screen');
});

// ランキング表示
socket.on('ranking-show', (data) => {
    const rankDiv = document.getElementById('my-rank');
    const myEntry = data.ranking.find(r => r.playerId === playerId);

    if (myEntry) {
        let rankText = `🏆 現在 ${myEntry.rank}位 / ${data.ranking.length}人`;

        if (myEntry.rankChange > 0) {
            rankText += ` <span class="rank-up">🔺${myEntry.rankChange}ランクUP!</span>`;
            rankDiv.innerHTML = rankText;
        } else if (myEntry.rankChange < 0) {
            rankText += ` <span class="rank-down">🔻${Math.abs(myEntry.rankChange)}ランクDOWN</span>`;
            rankDiv.innerHTML = rankText;
        } else {
            rankDiv.innerHTML = rankText;
        }

        rankDiv.classList.add('visible');
    }
});

// 待機画面に戻る
socket.on('back-to-waiting', () => {
    if (timerInterval) clearInterval(timerInterval);
    myAnswer = null;
    currentQuestionId = null;
    document.getElementById('my-rank').classList.remove('visible');
    document.getElementById('live-vote-section').style.display = 'none';
    showScreen('waiting-screen');
});

// ゲームリセット
socket.on('game-reset', () => {
    localStorage.clear();
    location.reload();
});

// 再接続時のゲーム状態同期
socket.on('game-state', (state) => {
    if (state.phase === 'waiting' && playerId) {
        showScreen('waiting-screen');
    }
});
