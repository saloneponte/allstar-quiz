const socket = io();

let timerInterval = null;
let hasImages = false;

// ===== 画面切替 =====
function showView(viewId) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById(viewId).classList.add('active');
}

// ===== 起動時QR読込 =====
(async () => {
    try {
        const res = await fetch('/api/qrcode');
        const data = await res.json();
        document.getElementById('screen-qr').src = data.qrDataUrl;
        document.getElementById('screen-qr-url').textContent = data.url;
        document.getElementById('qr-section').style.display = 'block';
    } catch (e) {
        console.log('QR load failed');
    }
})();

// ===== Socket.IO イベント =====

// ===== 設定反映 =====
socket.on('settings-update', (settings) => {
    // タイトル反映
    document.getElementById('main-title').innerHTML = (settings.title || 'オールスター<br>感謝祭').replace(/\n/g, '<br>');
    if (settings.subtitle) {
        document.getElementById('main-subtitle').textContent = settings.subtitle;
    }

    // 表紙パターン反映
    document.body.className = ''; // クラスリセット
    if (settings.cover_pattern && settings.cover_pattern !== 'default') {
        document.body.classList.add(`pattern-${settings.cover_pattern}`);
    }
});

// 参加者数更新
socket.on('player-joined', (data) => {
    const el = document.getElementById('screen-player-count');
    el.textContent = data.playerCount;
    el.style.animation = 'none';
    el.offsetHeight; // reflow
    el.style.animation = 'changePopUp 0.4s ease';
});

// 問題開始
socket.on('question-start', (data) => {
    document.getElementById('screen-question-text').textContent = data.text;
    document.getElementById('sq-a').textContent = data.choices.A;
    document.getElementById('sq-b').textContent = data.choices.B;
    document.getElementById('sq-c').textContent = data.choices.C;
    document.getElementById('sq-d').textContent = data.choices.D;

    // メイン画像処理
    const mainImgEl = document.getElementById('screen-question-image');
    if (data.image) {
        mainImgEl.src = data.image;
        mainImgEl.style.display = 'block';
    } else {
        mainImgEl.style.display = 'none';
        mainImgEl.src = '';
    }

    // ポイントバッジ処理
    const pointsBadge = document.getElementById('q-points-badge');
    if (data.points > 1) {
        pointsBadge.textContent = `CHANCE x${data.points}`;
        pointsBadge.style.display = 'inline-block';
        // チャンス問題演出（音など）があればここで再生
    } else {
        pointsBadge.style.display = 'none';
    }

    // 画像処理（選択肢）
    hasImages = false;
    ['A', 'B', 'C', 'D'].forEach(c => {
        const imgEl = document.getElementById('sq-img-' + c.toLowerCase());
        if (data.images && data.images[c]) {
            imgEl.src = data.images[c];
            imgEl.style.display = 'block';
            hasImages = true;
        } else {
            imgEl.style.display = 'none';
            imgEl.src = '';
        }
    });

    // 画像ありの場合レイアウト切り替え
    const choicesEl = document.getElementById('q-choices');
    if (hasImages) {
        choicesEl.classList.add('has-images');
    } else {
        choicesEl.classList.remove('has-images');
    }

    // 投票バー・正解/不正解マークリセット
    ['A', 'B', 'C', 'D'].forEach(c => {
        document.getElementById('vote-bar-' + c.toLowerCase()).style.width = '0%';
        document.getElementById('vote-pct-' + c.toLowerCase()).textContent = '0%';
        const choiceEl = document.getElementById('q-choice-' + c.toLowerCase());
        choiceEl.classList.remove('correct', 'incorrect');
    });

    document.getElementById('answered-fill').style.width = '0%';
    document.getElementById('answered-label').textContent = '0 / 0';

    showView('question-view');
    startTimer(data.timeLimit);
});

// タイマー
function startTimer(seconds) {
    if (timerInterval) clearInterval(timerInterval);

    const circumference = 2 * Math.PI * 54; // 339.292
    const progress = document.getElementById('timer-progress');
    const text = document.getElementById('timer-text');
    const startTime = Date.now();
    const duration = seconds * 1000;

    progress.classList.remove('danger');

    timerInterval = setInterval(() => {
        const elapsed = Date.now() - startTime;
        const remaining = Math.max(0, 1 - elapsed / duration);
        const secondsLeft = Math.ceil(remaining * seconds);

        progress.style.strokeDashoffset = circumference * (1 - remaining);
        text.textContent = secondsLeft;

        if (remaining < 0.25) {
            progress.classList.add('danger');
            text.style.color = '#ff3b5c';
        } else {
            text.style.color = '#ffffff';
        }

        if (remaining <= 0) {
            clearInterval(timerInterval);
            text.textContent = '0';
        }
    }, 50);
}

// 回答人数更新
socket.on('answer-count-update', (data) => {
    const pct = data.total > 0 ? (data.answered / data.total * 100) : 0;
    document.getElementById('answered-fill').style.width = pct + '%';
    document.getElementById('answered-label').textContent = `${data.answered} / ${data.total}`;
});

// リアルタイム投票分布更新
socket.on('vote-distribution-update', (data) => {
    const dist = data.distribution;
    ['A', 'B', 'C', 'D'].forEach(c => {
        const barEl = document.getElementById('vote-bar-' + c.toLowerCase());
        const pctEl = document.getElementById('vote-pct-' + c.toLowerCase());
        const pct = dist.percentages[c];
        barEl.style.width = pct + '%';
        pctEl.textContent = pct + '%';

        // 高い投票率にグロー効果
        if (pct >= 40) {
            barEl.classList.add('hot');
        } else {
            barEl.classList.remove('hot');
        }
    });
});

// 結果表示
socket.on('result-show', (data) => {
    if (timerInterval) clearInterval(timerInterval);

    // 問題文復元
    document.getElementById('result-q-text').textContent =
        document.getElementById('screen-question-text').textContent;

    // 正解表示
    const correctText = `${data.correctAnswer}: ${data.choices[data.correctAnswer]}`;
    document.getElementById('result-correct').textContent = correctText;

    // 問題画面の選択肢にも正解/不正解マーク
    ['A', 'B', 'C', 'D'].forEach(c => {
        const choiceEl = document.getElementById('q-choice-' + c.toLowerCase());
        if (c === data.correctAnswer) {
            choiceEl.classList.add('correct');
        } else {
            choiceEl.classList.add('incorrect');
        }
    });

    // 棒グラフ
    const total = data.answerStats.A + data.answerStats.B + data.answerStats.C + data.answerStats.D;
    const maxCount = Math.max(data.answerStats.A, data.answerStats.B, data.answerStats.C, data.answerStats.D, 1);

    const barsContainer = document.getElementById('result-bars');
    barsContainer.innerHTML = '';

    ['A', 'B', 'C', 'D'].forEach(c => {
        const count = data.answerStats[c];
        const heightPct = (count / maxCount) * 200;
        const isCorrect = c === data.correctAnswer;
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;

        const col = document.createElement('div');
        col.className = `result-bar-col${isCorrect ? ' correct' : ''}`;

        const imgHtml = (data.images && data.images[c])
            ? `<img class="result-bar-img" src="${data.images[c]}" alt="${c}">`
            : '';

        col.innerHTML = `
      <div class="result-bar-value">${count}人 (${pct}%)</div>
      <div class="result-bar result-bar-${c.toLowerCase()}" style="height: 0px;"></div>
      ${imgHtml}
      <div class="result-bar-label">${c}: ${data.choices[c].substring(0, 8)}</div>
    `;

        barsContainer.appendChild(col);

        // アニメーション
        requestAnimationFrame(() => {
            setTimeout(() => {
                col.querySelector('.result-bar').style.height = Math.max(heightPct, 10) + 'px';
            }, 100);
        });
    });

    // 少し遅延して結果表示に切替
    setTimeout(() => {
        showView('result-view');
    }, 1500);
});

// ランキング表示
socket.on('ranking-show', (data) => {
    const list = document.getElementById('ranking-list');
    list.innerHTML = '';

    data.ranking.forEach((entry, index) => {
        const item = document.createElement('div');
        item.className = 'rank-item';

        if (index === 0) item.classList.add('top-1');
        else if (index === 1) item.classList.add('top-2');
        else if (index === 2) item.classList.add('top-3');

        if (entry.rankChange > 0) {
            item.classList.add('rank-up-anim');
        }

        const medal = index === 0 ? '👑' : index === 1 ? '🥈' : index === 2 ? '🥉' : '';
        const changeHtml = entry.rankChange > 0
            ? `<div class="rank-change up">🔺${entry.rankChange}UP</div>`
            : entry.rankChange < 0
                ? `<div class="rank-change down">🔻${Math.abs(entry.rankChange)}</div>`
                : entry.previousRank
                    ? `<div class="rank-change same">→</div>`
                    : `<div class="rank-change same">NEW</div>`;

        const timeDisplay = (entry.totalTime / 1000).toFixed(1);

        item.innerHTML = `
      <div class="rank-number">${entry.rank}</div>
      ${medal ? `<div class="rank-medal">${medal}</div>` : ''}
      <div class="rank-name">${escapeHtml(entry.playerName)}</div>
      <div class="rank-stats">
        <div class="rank-correct">${entry.totalPoints}pt</div>
        <div>${timeDisplay}秒</div>
      </div>
      ${changeHtml}
    `;

        // アニメーション付与
        item.style.opacity = '0';
        item.style.transform = 'translateX(40px)';
        list.appendChild(item);

        setTimeout(() => {
            item.style.transition = 'all 0.5s cubic-bezier(0.4, 0, 0.2, 1)';
            item.style.opacity = '1';
            item.style.transform = 'translateX(0)';
        }, index * 100);
    });

    showView('ranking-view');

    // 1位がいたら紙吹雪
    if (data.ranking.length > 0 && data.ranking[0].rankChange > 0) {
        launchConfetti();
    }
});

// 紙吹雪演出
function launchConfetti() {
    const colors = ['#ffd700', '#ff3b5c', '#3b82f6', '#10b981', '#f59e0b', '#a855f7'];

    for (let i = 0; i < 50; i++) {
        const piece = document.createElement('div');
        piece.className = 'confetti-piece';
        piece.style.left = Math.random() * 100 + 'vw';
        piece.style.background = colors[Math.floor(Math.random() * colors.length)];
        piece.style.animationDelay = Math.random() * 2 + 's';
        piece.style.animationDuration = (2 + Math.random() * 2) + 's';
        piece.style.borderRadius = Math.random() > 0.5 ? '50%' : '2px';
        piece.style.width = (6 + Math.random() * 8) + 'px';
        piece.style.height = (6 + Math.random() * 8) + 'px';
        document.body.appendChild(piece);

        setTimeout(() => piece.remove(), 5000);
    }
}

// 待機画面復帰
socket.on('back-to-waiting', () => {
    if (timerInterval) clearInterval(timerInterval);
    showView('waiting-view');
});

// ゲームリセット
socket.on('game-reset', () => {
    if (timerInterval) clearInterval(timerInterval);
    document.getElementById('screen-player-count').textContent = '0';
    showView('waiting-view');
});

// ===== ユーティリティ =====
function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}
