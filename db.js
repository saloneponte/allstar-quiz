const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'data.json');

// デフォルトデータ
const defaultData = {
  settings: {
    title: 'オールスター感謝祭',
    subtitle: 'QUIZ SHOW',
    cover_pattern: 'default', // default, blue, red, gold
    title_music: 'theme', // pending implementation
  },
  players: [],
  questions: [],
  answers: [],
  nextQuestionId: 1,
};

// データ読み込み
function loadData() {
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf-8');
      const loaded = JSON.parse(raw);
      // マージして新しいフィールドを補完
      return {
        ...defaultData,
        ...loaded,
        settings: { ...defaultData.settings, ...loaded.settings }
      };
    }
  } catch (e) {
    console.error('DB load error:', e.message);
  }
  return { ...defaultData };
}

// データ保存
function saveData(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

// 初期化
let data = loadData();

const db = {
  // ===== Settings =====
  getSettings() {
    return data.settings;
  },

  updateSettings(newSettings) {
    data.settings = { ...data.settings, ...newSettings };
    saveData(data);
    return data.settings;
  },

  // ===== Players =====
  getAllPlayers() {
    return data.players;
  },

  getPlayer(id) {
    return data.players.find(p => p.id === id) || null;
  },

  addPlayer(id, name) {
    const player = { id, name, created_at: new Date().toISOString() };
    data.players.push(player);
    saveData(data);
    return player;
  },

  getPlayerCount() {
    return data.players.length;
  },

  // ===== Questions =====
  getAllQuestions() {
    return data.questions.sort((a, b) => a.order_num - b.order_num || a.id - b.id);
  },

  getQuestion(id) {
    return data.questions.find(q => q.id === id) || null;
  },

  addQuestion(q) {
    const maxOrder = data.questions.reduce((max, q) => Math.max(max, q.order_num || 0), 0);
    const question = {
      id: data.nextQuestionId++,
      text: q.text,
      image: q.image || null, // 問題文の画像
      points: parseInt(q.points) || 1, // 正解時のポイント
      choice_a: q.choice_a,
      choice_b: q.choice_b,
      choice_c: q.choice_c,
      choice_d: q.choice_d,
      image_a: q.image_a || null,
      image_b: q.image_b || null,
      image_c: q.image_c || null,
      image_d: q.image_d || null,
      correct_answer: q.correct_answer,
      time_limit: q.time_limit || 10,
      order_num: maxOrder + 1,
    };
    data.questions.push(question);
    saveData(data);
    return question;
  },

  updateQuestion(id, q) {
    const idx = data.questions.findIndex(x => x.id === id);
    if (idx === -1) return null;
    data.questions[idx] = {
      ...data.questions[idx],
      text: q.text,
      image: q.image !== undefined ? q.image : data.questions[idx].image,
      points: q.points !== undefined ? parseInt(q.points) : (data.questions[idx].points || 1),
      choice_a: q.choice_a,
      choice_b: q.choice_b,
      choice_c: q.choice_c,
      choice_d: q.choice_d,
      image_a: q.image_a !== undefined ? q.image_a : data.questions[idx].image_a,
      image_b: q.image_b !== undefined ? q.image_b : data.questions[idx].image_b,
      image_c: q.image_c !== undefined ? q.image_c : data.questions[idx].image_c,
      image_d: q.image_d !== undefined ? q.image_d : data.questions[idx].image_d,
      correct_answer: q.correct_answer,
      time_limit: q.time_limit || 10,
    };
    saveData(data);
    return data.questions[idx];
  },

  deleteQuestion(id) {
    data.questions = data.questions.filter(q => q.id !== id);
    data.answers = data.answers.filter(a => a.question_id !== id);
    saveData(data);
  },

  // ===== Answers =====
  getAnswer(playerId, questionId) {
    return data.answers.find(a => a.player_id === playerId && a.question_id === questionId) || null;
  },

  addAnswer(a) {
    const answer = {
      id: data.answers.length + 1,
      player_id: a.player_id,
      question_id: a.question_id,
      selected_answer: a.selected_answer,
      is_correct: a.is_correct,
      response_time_ms: a.response_time_ms,
      answered_at: new Date().toISOString(),
    };
    data.answers.push(answer);
    saveData(data);
    return answer;
  },

  getAnswerCountForQuestion(questionId) {
    return data.answers.filter(a => a.question_id === questionId).length;
  },

  getAnswerStatsForQuestion(questionId) {
    const qAnswers = data.answers.filter(a => a.question_id === questionId);
    return {
      A: qAnswers.filter(a => a.selected_answer === 'A').length,
      B: qAnswers.filter(a => a.selected_answer === 'B').length,
      C: qAnswers.filter(a => a.selected_answer === 'C').length,
      D: qAnswers.filter(a => a.selected_answer === 'D').length,
    };
  },

  // 正解が変更された場合に回答の正誤を再判定
  updateAnswerCorrectness(questionId, newCorrectAnswer) {
    let updated = false;
    data.answers.forEach(a => {
      if (a.question_id === questionId) {
        a.is_correct = (a.selected_answer === newCorrectAnswer);
        updated = true;
      }
    });
    if (updated) saveData(data);
  },

  // リアルタイム投票分布（%付き）
  getVoteDistribution(questionId) {
    const stats = this.getAnswerStatsForQuestion(questionId);
    const total = stats.A + stats.B + stats.C + stats.D;
    return {
      counts: stats,
      total,
      percentages: {
        A: total > 0 ? Math.round((stats.A / total) * 100) : 0,
        B: total > 0 ? Math.round((stats.B / total) * 100) : 0,
        C: total > 0 ? Math.round((stats.C / total) * 100) : 0,
        D: total > 0 ? Math.round((stats.D / total) * 100) : 0,
      },
    };
  },

  getPlayerStats(playerId, questionIds) {
    const relevant = data.answers.filter(
      a => a.player_id === playerId && questionIds.includes(a.question_id)
    );

    // ポイント計算
    let totalPoints = 0;
    let correctCount = 0;

    // 質問データをマップ化して高速アクセス
    const questionMap = new Map(data.questions.map(q => [q.id, q]));

    relevant.forEach(a => {
      if (a.is_correct) {
        correctCount++;
        const q = questionMap.get(a.question_id);
        if (q) {
          totalPoints += (q.points || 1);
        } else {
          totalPoints += 1; // フォールバック
        }
      }
    });

    return {
      correct_count: correctCount,
      total_points: totalPoints,
      total_time: relevant.reduce((sum, a) => sum + a.response_time_ms, 0),
    };
  },

  // ===== Reset =====
  reset() {
    data.players = [];
    data.answers = [];
    saveData(data);
  },
};

module.exports = db;
