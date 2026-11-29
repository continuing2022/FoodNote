const STORAGE_KEY = 'meal-diary-state-v2'
const LEGACY_STORAGE_KEY = 'meal-diary-state-v1'
const MOCK_DELAY_MS = 1300
const MAX_NOTE_LENGTH = 120
const MAX_TITLE_LENGTH = 28
const MAX_HYDRATION_CUPS = 8

const STYLE_OPTIONS = ['插画', '黏土', '漫画']
const MEAL_SLOTS = [
  { key: 'breakfast', label: '早餐', emoji: '☀️', timeHint: '06:30 - 10:00', tagline: '唤醒清晨的第一口热气' },
  { key: 'lunch', label: '午餐', emoji: '🍱', timeHint: '11:30 - 14:00', tagline: '认真充能的午间食光' },
  { key: 'dinner', label: '晚餐', emoji: '🍲', timeHint: '17:30 - 20:30', tagline: '卸下疲惫的傍晚烟火' },
  { key: 'lateNight', label: '夜宵', emoji: '🌙', timeHint: '21:00 - 01:00', tagline: '夜色里的小小温柔慰藉' }
]

const MOOD_OPTIONS = [
  { key: 'satisfied', emoji: '😋', label: '超满足', bg: '#FFF0E0', color: '#B85D18' },
  { key: 'healing', emoji: '🥰', label: '被治愈', bg: '#FDE9E7', color: '#C4453E' },
  { key: 'surprise', emoji: '✨', label: '小惊喜', bg: '#FFF6D8', color: '#9E7312' },
  { key: 'fresh', emoji: '🌿', label: '清爽轻盈', bg: '#E6F4EB', color: '#3B7E54' },
  { key: 'cozy', emoji: '🔥', label: '热气腾腾', bg: '#FFEBE3', color: '#C24E2B' },
  { key: 'chill', emoji: '☕', label: '慢享一刻', bg: '#EFEBF8', color: '#6652A3' }
]

const SCENE_OPTIONS = [
  { key: 'homemade', emoji: '🍳', label: '自己做' },
  { key: 'dinein', emoji: '🍽️', label: '堂食探店' },
  { key: 'takeout', emoji: '🛵', label: '温暖外卖' },
  { key: 'solo', emoji: '🎧', label: '一人食' },
  { key: 'family', emoji: '🏠', label: '家人同桌' },
  { key: 'friends', emoji: '🥂', label: '朋友小聚' }
]

const FOOD_TAG_OPTIONS = [
  { key: 'veggie', emoji: '🥬', label: '蔬果膳食' },
  { key: 'protein', emoji: '🥩', label: '优质蛋白' },
  { key: 'grain', emoji: '🌾', label: '谷物主食' },
  { key: 'soup', emoji: '🍲', label: '暖汤茶饮' },
  { key: 'sweet', emoji: '🍰', label: '甜点小食' }
]

const DRINK_TYPES = [
  { key: 'water', emoji: '💧', label: '温水' },
  { key: 'tea', emoji: '🍵', label: '茶饮' },
  { key: 'coffee', emoji: '☕', label: '咖啡' }
]

const NOTE_PROMPTS = [
  '热气腾腾端上桌，第一口就被治愈了 ♡',
  '忙碌日子里，也有好好坐下来吃这一餐。',
  '自己动手做的家常味，简单却踏实。',
  '窗外阳光很好，慢慢享受的松弛食光 ✨',
  '和喜欢的人边聊边吃，幸福感翻倍。',
  '给今天努力生活的自己一点美味小犒赏。'
]

const MEAL_INSPIRATIONS = {
  breakfast: [
    { slotKey: 'breakfast', emoji: '🥑', title: '牛油果太阳蛋烤吐司', desc: '酥脆全麦底配流心蛋黄，再冲一杯热拿铁，元气满满。', tag: '晨间治愈' },
    { slotKey: 'breakfast', emoji: '🥟', title: '鲜肉小馄饨配溏心蛋', desc: '紫菜虾皮汤底暖胃又妥帖，唤醒微凉的早晨。', tag: '中式暖胃' },
    { slotKey: 'breakfast', emoji: '🥣', title: '桂花酒酿燕麦酸奶碗', desc: '铺上蓝莓与烤坚果，清甜微香毫无负担。', tag: '轻盈快手' },
    { slotKey: 'breakfast', emoji: '🥞', title: '热豆浆配脆油条饭团', desc: '熟悉的街角烟火气，碳水带来的踏实快乐。', tag: '街头烟火' }
  ],
  lunch: [
    { slotKey: 'lunch', emoji: '🥗', title: '香煎鸡胸彩虹能量碗', desc: '烤南瓜、圣女果与羽衣甘蓝，清爽不犯困。', tag: '午间充能' },
    { slotKey: 'lunch', emoji: '🍜', title: '番茄牛腩手工粗面', desc: '浓郁酸甜汤汁裹满面条，每一口都扎实满足。', tag: '酸甜开胃' },
    { slotKey: 'lunch', emoji: '🍛', title: '日式滑蛋猪排咖喱饭', desc: '酥脆猪排遇上温润咖喱，治愈一上午的忙碌。', tag: '碳水快乐' },
    { slotKey: 'lunch', emoji: '🍲', title: '菌菇豆腐花甲焖煲', desc: '鲜美滚烫，配一碗五常白米饭刚刚好。', tag: '鲜香下饭' }
  ],
  dinner: [
    { slotKey: 'dinner', emoji: '🍲', title: '寿喜烧肥牛蔬菜小锅', desc: '咕嘟咕嘟冒着热气，把傍晚的疲惫统统煮化。', tag: '温暖收官' },
    { slotKey: 'dinner', emoji: '🐟', title: '清蒸海鲈鱼配蒜蓉时蔬', desc: '鲜嫩低负担，家里灯光下最舒服的一顿晚饭。', tag: '家常清鲜' },
    { slotKey: 'dinner', emoji: '🍝', title: '罗勒松子青酱海鲜意面', desc: '草本清香与大虾弹牙交织，给普通周中一点仪式感。', tag: '小馆风味' },
    { slotKey: 'dinner', emoji: '🥘', title: '板栗红烧鸡翅配莲藕汤', desc: '软糯香甜，最适合慢慢吃、慢慢聊。', tag: '时令暖食' }
  ],
  lateNight: [
    { slotKey: 'lateNight', emoji: '🥛', title: '肉桂热牛奶配燕麦曲奇', desc: '温温柔柔甜入梦乡，不给肠胃添负担。', tag: '微甜助眠' },
    { slotKey: 'lateNight', emoji: '🍢', title: '关东煮萝卜海带昆布汤', desc: '清澈鲜甜的热汤下肚，深夜瞬间变得柔软。', tag: '深夜暖汤' },
    { slotKey: 'lateNight', emoji: '🍜', title: '葱油拌小面加荷包蛋', desc: '十分钟搞定的灵魂香气，犒劳晚归的自己。', tag: '灵魂夜食' },
    { slotKey: 'lateNight', emoji: '🍮', title: '桂花银耳莲子小甜汤', desc: '温润清甜，伴着音乐享受独处夜时光。', tag: '温润滋养' }
  ]
}

const VALID_MOODS = new Set(MOOD_OPTIONS.map((item) => item.key))
const VALID_SCENES = new Set(SCENE_OPTIONS.map((item) => item.key))
const VALID_FOOD_TAGS = new Set(FOOD_TAG_OPTIONS.map((item) => item.key))
const VALID_DRINKS = new Set(DRINK_TYPES.map((item) => item.key))

const MOOD_MAP = new Map(MOOD_OPTIONS.map((item) => [item.key, item]))
const SCENE_MAP = new Map(SCENE_OPTIONS.map((item) => [item.key, item]))
const FOOD_TAG_MAP = new Map(FOOD_TAG_OPTIONS.map((item) => [item.key, item]))

let sequence = 0

function createId(prefix) {
  sequence += 1
  return `${prefix}-${Date.now()}-${sequence}`
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value))
}

function defaultState() {
  return {
    schemaVersion: 2,
    records: [],
    stylePreference: '插画',
    lastAutomaticRecapDateKey: '',
    dailyLogs: {}
  }
}

function normalizeStringArray(raw, validSet, maxCount) {
  if (!Array.isArray(raw)) return []
  const unique = []
  raw.forEach((item) => {
    if (typeof item === 'string' && validSet.has(item) && !unique.includes(item) && unique.length < maxCount) {
      unique.push(item)
    }
  })
  return unique
}

function legacyStylizationTask(record) {
  const fallbackCompleted = Boolean(record.stylizedImage)
  const rawStatus = record.stylizationStatus || (fallbackCompleted ? 'completed' : 'skipped')
  const status = ['processing', 'completed', 'failed', 'skipped'].includes(rawStatus) ? rawStatus : 'skipped'
  return {
    id: `legacy-stylization-${record.id}`,
    status,
    startedAt: record.createdAt || Date.now(),
    completedAt: status === 'completed' || status === 'skipped' ? (record.updatedAt || record.createdAt || Date.now()) : null,
    error: ''
  }
}

function normalizeStylizationTask(task, record) {
  if (!task || typeof task !== 'object') return legacyStylizationTask(record)
  const status = ['processing', 'completed', 'failed', 'skipped'].includes(task.status)
    ? task.status
    : (record.stylizedImage ? 'completed' : 'skipped')
  return {
    ...task,
    id: task.id || `legacy-stylization-${record.id}`,
    status,
    startedAt: task.startedAt || record.createdAt || Date.now(),
    completedAt: task.completedAt || (status === 'completed' || status === 'skipped' ? (record.updatedAt || Date.now()) : null),
    error: task.error || ''
  }
}

function normalizeRecord(record) {
  return {
    id: record.id,
    dateKey: record.dateKey,
    slotKey: record.slotKey,
    imagePath: record.imagePath,
    imageManaged: Boolean(record.imageManaged),
    style: STYLE_OPTIONS.includes(record.style) ? record.style : '插画',
    createdAt: record.createdAt || Date.now(),
    updatedAt: record.updatedAt || record.createdAt || Date.now(),
    title: typeof record.title === 'string' ? record.title.trim().slice(0, MAX_TITLE_LENGTH) : '',
    note: typeof record.note === 'string' ? record.note.slice(0, MAX_NOTE_LENGTH) : '',
    mood: typeof record.mood === 'string' && VALID_MOODS.has(record.mood) ? record.mood : '',
    sceneTags: normalizeStringArray(record.sceneTags, VALID_SCENES, 3),
    foodTags: normalizeStringArray(record.foodTags, VALID_FOOD_TAGS, 5),
    favorite: Boolean(record.favorite),
    isSample: Boolean(record.isSample),
    stylizedImage: record.stylizedImage || '',
    stylizedImageManaged: Boolean(record.stylizedImageManaged),
    stylizationTask: normalizeStylizationTask(record.stylizationTask, record),
    isMock: record.isMock !== false,
    remote: record.remote && typeof record.remote === 'object' ? clone(record.remote) : null
  }
}

function normalizeCupCount(count) {
  return Math.max(0, Math.min(MAX_HYDRATION_CUPS, Math.round(Number(count) || 0)))
}

function normalizeDailyLogs(rawLogs) {
  if (!rawLogs || typeof rawLogs !== 'object') return {}
  const normalized = {}
  Object.keys(rawLogs).forEach((dateKey) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return
    const entry = rawLogs[dateKey]
    if (!entry || typeof entry !== 'object') return
    const drinkType = VALID_DRINKS.has(entry.drinkType) ? entry.drinkType : 'water'
    const cupsByDrink = {}
    for (const { key } of DRINK_TYPES) {
      // Older logs kept one count next to the last selected drink.
      const count = entry.cupsByDrink ? entry.cupsByDrink[key] : (key === drinkType ? entry.cups : 0)
      cupsByDrink[key] = normalizeCupCount(count)
    }
    normalized[dateKey] = {
      cupsByDrink,
      drinkType,
      updatedAt: Number(entry.updatedAt) || Date.now()
    }
  })
  return normalized
}

function normalizeState(rawState) {
  const state = rawState && typeof rawState === 'object' ? rawState : defaultState()
  return {
    schemaVersion: 2,
    records: Array.isArray(state.records) ? state.records.map(normalizeRecord) : [],
    stylePreference: STYLE_OPTIONS.includes(state.stylePreference) ? state.stylePreference : '插画',
    lastAutomaticRecapDateKey: state.lastAutomaticRecapDateKey || '',
    dailyLogs: normalizeDailyLogs(state.dailyLogs)
  }
}

function readState() {
  const current = wx.getStorageSync(STORAGE_KEY)
  const state = normalizeState(current || wx.getStorageSync(LEGACY_STORAGE_KEY))
  if (!current || current.schemaVersion !== 2) wx.setStorageSync(STORAGE_KEY, state)
  return state
}

function writeState(state) {
  const normalized = normalizeState(state)
  wx.setStorageSync(STORAGE_KEY, normalized)
  return normalized
}

function makeStylizationTask({ skipped = false, now = Date.now() } = {}) {
  return {
    id: createId('stylization'),
    status: skipped ? 'skipped' : 'processing',
    startedAt: now,
    completedAt: skipped ? now : null,
    error: ''
  }
}

function getMoodMeta(moodKey) {
  return MOOD_MAP.get(moodKey) || null
}

function getSceneMeta(sceneKey) {
  return SCENE_MAP.get(sceneKey) || null
}

function getFoodTagMeta(tagKey) {
  return FOOD_TAG_MAP.get(tagKey) || null
}

function decorateRecordMeta(record) {
  if (!record) return null
  const moodMeta = getMoodMeta(record.mood)
  const sceneMetas = (record.sceneTags || []).map(getSceneMeta).filter(Boolean)
  const foodMetas = (record.foodTags || []).map(getFoodTagMeta).filter(Boolean)
  return {
    ...record,
    moodMeta,
    sceneMetas,
    foodMetas
  }
}

function getRecord(dateKey, slotKey) {
  return readState().records.find((record) => record.dateKey === dateKey && record.slotKey === slotKey) || null
}

function getRecords(dateKey) {
  return readState().records.filter((record) => record.dateKey === dateKey)
}

function getAllRecords() {
  return readState().records
}

function createRecord({
  dateKey,
  slotKey,
  imagePath,
  imageManaged = false,
  isMock = true,
  skipStylization = false,
  style,
  title,
  note,
  mood,
  sceneTags,
  foodTags,
  favorite,
  isSample = false
}) {
  const now = Date.now()
  const state = readState()
  const replacedRecord = state.records.find((record) => record.dateKey === dateKey && record.slotKey === slotKey) || null
  const previousRecord = replacedRecord && !replacedRecord.isSample ? replacedRecord : null
  state.records = state.records.filter((record) => !(record.dateKey === dateKey && record.slotKey === slotKey))
  const resolvedStyle = STYLE_OPTIONS.includes(style) ? style : (state.stylePreference || '插画')
  const resolvedNote = typeof note === 'string'
    ? note.slice(0, MAX_NOTE_LENGTH)
    : (previousRecord ? previousRecord.note : '')
  const resolvedTitle = typeof title === 'string'
    ? title.trim().slice(0, MAX_TITLE_LENGTH)
    : (previousRecord ? previousRecord.title : '')
  const resolvedMood = typeof mood === 'string'
    ? (VALID_MOODS.has(mood) ? mood : '')
    : (previousRecord ? previousRecord.mood : '')
  const resolvedSceneTags = Array.isArray(sceneTags)
    ? normalizeStringArray(sceneTags, VALID_SCENES, 3)
    : (previousRecord ? previousRecord.sceneTags : [])
  const resolvedFoodTags = Array.isArray(foodTags)
    ? normalizeStringArray(foodTags, VALID_FOOD_TAGS, 5)
    : (previousRecord ? previousRecord.foodTags : [])
  const resolvedFavorite = typeof favorite === 'boolean'
    ? favorite
    : Boolean(previousRecord && previousRecord.favorite)

  const record = {
    id: createId(`meal-${slotKey}`),
    dateKey,
    slotKey,
    imagePath,
    imageManaged,
    style: resolvedStyle,
    createdAt: now,
    updatedAt: now,
    title: resolvedTitle,
    note: resolvedNote,
    mood: resolvedMood,
    sceneTags: resolvedSceneTags,
    foodTags: resolvedFoodTags,
    favorite: resolvedFavorite,
    isSample: Boolean(isSample),
    stylizationTask: makeStylizationTask({ skipped: Boolean(skipStylization), now }),
    stylizedImage: '',
    stylizedImageManaged: false,
    isMock: skipStylization ? false : isMock !== false,
    remote: null
  }
  state.records.unshift(record)
  writeState(state)
  return { record: normalizeRecord(record), replacedRecord }
}

function applyTaskResultToState(state, { recordId, taskType = 'stylization', taskId, result, completedAt = Date.now() }) {
  if (taskType !== 'stylization') return false
  const record = state.records.find((item) => item.id === recordId)
  if (!record || !record.stylizationTask || record.stylizationTask.id !== taskId || record.stylizationTask.status !== 'processing') {
    return false
  }
  record.stylizationTask = { ...record.stylizationTask, status: 'completed', completedAt, error: '' }
  record.updatedAt = completedAt
  record.stylizedImage = result.imagePath
  record.stylizedImageManaged = Boolean(result.imageManaged)
  return true
}

function applyTaskResult(payload) {
  const state = readState()
  if (!applyTaskResultToState(state, payload)) return false
  writeState(state)
  return true
}

function failTask({ recordId, taskType = 'stylization', taskId, error }) {
  if (taskType !== 'stylization') return false
  const state = readState()
  const record = state.records.find((item) => item.id === recordId)
  if (!record || !record.stylizationTask || record.stylizationTask.id !== taskId || record.stylizationTask.status !== 'processing') {
    return false
  }
  const now = Date.now()
  record.stylizationTask = {
    ...record.stylizationTask,
    status: 'failed',
    completedAt: now,
    error: error || '处理失败，请稍后重试。'
  }
  record.updatedAt = now
  writeState(state)
  return true
}

function finishPendingRecords(now = Date.now()) {
  const state = readState()
  let changed = false
  state.records.forEach((record) => {
    if (record.isMock === false) return
    if (record.stylizationTask.status === 'processing' && now - record.stylizationTask.startedAt >= MOCK_DELAY_MS) {
      changed = applyTaskResultToState(state, {
        recordId: record.id,
        taskType: 'stylization',
        taskId: record.stylizationTask.id,
        result: { imagePath: record.imagePath, imageManaged: false },
        completedAt: now
      }) || changed
    }
  })
  if (changed) writeState(state)
  return state.records
}

function getRecordById(id) {
  finishPendingRecords()
  return readState().records.find((record) => record.id === id) || null
}

function updateRecord(id, patch) {
  const state = readState()
  const record = state.records.find((item) => item.id === id)
  if (!record) return null
  Object.assign(record, patch, { updatedAt: Date.now() })
  writeState(state)
  return normalizeRecord(record)
}

function toggleFavorite(id) {
  const state = readState()
  const record = state.records.find((item) => item.id === id)
  if (!record) return null
  record.favorite = !record.favorite
  record.updatedAt = Date.now()
  writeState(state)
  return normalizeRecord(record)
}

function retryStylization(id, nextStyle, { isMock } = {}) {
  const state = readState()
  const record = state.records.find((item) => item.id === id)
  if (!record || record.isSample) return null
  if (STYLE_OPTIONS.includes(nextStyle)) {
    record.style = nextStyle
  }
  if (typeof isMock === 'boolean') {
    record.isMock = isMock
  }
  record.stylizationTask = makeStylizationTask({ skipped: false })
  record.updatedAt = Date.now()
  writeState(state)
  return normalizeRecord(record)
}

function deleteRecord(id) {
  const state = readState()
  const record = state.records.find((item) => item.id === id) || null
  state.records = state.records.filter((item) => item.id !== id)
  writeState(state)
  return record
}

function clearAllRecords() {
  const state = readState()
  const removed = state.records.slice()
  state.records = []
  state.lastAutomaticRecapDateKey = ''
  state.dailyLogs = {}
  writeState(state)
  return removed
}

function getDailyLog(dateKey) {
  const state = readState()
  const entry = state.dailyLogs[dateKey]
  const drinkType = entry ? entry.drinkType : 'water'
  const drinkMeta = DRINK_TYPES.find((item) => item.key === drinkType) || DRINK_TYPES[0]
  const cupsByDrink = entry ? entry.cupsByDrink : {}
  return {
    dateKey,
    cups: cupsByDrink[drinkType] || 0,
    totalCups: Object.values(cupsByDrink).reduce((total, count) => total + count, 0),
    maxCups: MAX_HYDRATION_CUPS,
    drinkType,
    drinkEmoji: drinkMeta.emoji,
    drinkLabel: drinkMeta.label
  }
}

function setDailyHydration(dateKey, cups, drinkType) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return getDailyLog(dateKey)
  const state = readState()
  const prev = state.dailyLogs[dateKey]
  const nextDrink = VALID_DRINKS.has(drinkType) ? drinkType : (prev ? prev.drinkType : 'water')
  const cupsByDrink = { ...prev?.cupsByDrink }
  if (cups !== undefined) cupsByDrink[nextDrink] = normalizeCupCount(cups)
  state.dailyLogs[dateKey] = {
    cupsByDrink,
    drinkType: nextDrink,
    updatedAt: Date.now()
  }
  writeState(state)
  return getDailyLog(dateKey)
}

function getDietaryGentleHint(dateKey) {
  const records = getRecords(dateKey)
  if (!records.length) {
    return {
      icon: '🌱',
      title: '零负担食光记录',
      body: '拍下今天任意一餐，贴一枚心情印章，把普通日常留成温暖插画。'
    }
  }
  const confirmedTags = new Set()
  records.forEach((record) => {
    ;(record.foodTags || []).forEach((tag) => confirmedTags.add(tag))
  })
  if (!confirmedTags.size) {
    return {
      icon: '🏷️',
      title: '可为这餐盖一枚风味印章',
      body: '点进餐食详情勾选「蔬果 / 蛋白 / 暖汤」等印章，即可解锁温和的下一餐搭配灵感。'
    }
  }
  if (!confirmedTags.has('veggie')) {
    return {
      icon: '🥬',
      title: '下一餐的温柔小建议',
      body: '今天还没标记蔬果类食物，下一餐不妨添一碟绿叶菜或清甜水果，让餐盘色彩更鲜活。'
    }
  }
  if (!confirmedTags.has('protein')) {
    return {
      icon: '🥚',
      title: '下一餐的温柔小建议',
      body: '今天已品尝了清爽蔬果，下一餐可以搭配鸡蛋、豆腐或鱼虾，补充温和饱足感。'
    }
  }
  if (!confirmedTags.has('soup')) {
    return {
      icon: '🍲',
      title: '今日饮食色彩很丰富',
      body: '蔬果与蛋白质都已兼顾，晚些时候来一碗清汤或热茶，肠胃会更舒坦 ♡'
    }
  }
  return {
    icon: '✨',
    title: '今天把身体照顾得很好',
    body: '餐盘里有菜有肉也有暖汤，不追求严苛数字，享受食物本身就是最好的生活节奏。'
  }
}

function drawMealInspiration(preferredSlotKey, excludeTitle = '') {
  const slotKey = MEAL_INSPIRATIONS[preferredSlotKey] ? preferredSlotKey : 'lunch'
  const pool = MEAL_INSPIRATIONS[slotKey]
  const candidates = pool.filter((item) => item.title !== excludeTitle)
  const source = candidates.length ? candidates : pool
  const picked = source[Math.floor(Math.random() * source.length)]
  const slotMeta = MEAL_SLOTS.find((item) => item.key === slotKey)
  return {
    ...picked,
    slotLabel: slotMeta ? slotMeta.label : '这一餐'
  }
}

function getStorageSummary() {
  const records = readState().records
  const dateSet = new Set(records.map((item) => item.dateKey))
  const noteCount = records.filter((item) => Boolean(item.note && item.note.trim())).length
  const favoriteCount = records.filter((item) => Boolean(item.favorite)).length
  const stylizedCount = records.filter((item) => recordHasStylized(item)).length
  const sampleCount = records.filter((item) => Boolean(item.isSample)).length
  return {
    totalMeals: records.length,
    totalDays: dateSet.size,
    noteCount,
    favoriteCount,
    stylizedCount,
    sampleCount
  }
}

function recordHasStylized(record) {
  return Boolean(record && record.stylizedImage && record.stylizationTask && record.stylizationTask.status === 'completed')
}

function getInsightsSummary() {
  finishPendingRecords()
  const state = readState()
  const records = state.records
  const dateMap = new Map()
  const slotCounts = { breakfast: 0, lunch: 0, dinner: 0, lateNight: 0 }
  const moodCounts = new Map()
  const sceneCounts = new Map()
  const foodCounts = new Map()

  records.forEach((record) => {
    dateMap.set(record.dateKey, (dateMap.get(record.dateKey) || 0) + 1)
    if (record.slotKey in slotCounts) slotCounts[record.slotKey] += 1
    if (record.mood && MOOD_MAP.has(record.mood)) {
      moodCounts.set(record.mood, (moodCounts.get(record.mood) || 0) + 1)
    }
    ;(record.sceneTags || []).forEach((key) => {
      if (SCENE_MAP.has(key)) sceneCounts.set(key, (sceneCounts.get(key) || 0) + 1)
    })
    ;(record.foodTags || []).forEach((key) => {
      if (FOOD_TAG_MAP.has(key)) foodCounts.set(key, (foodCounts.get(key) || 0) + 1)
    })
  })

  const totalMeals = records.length
  const totalDays = dateMap.size
  const noteCount = records.filter((item) => Boolean(item.note && item.note.trim())).length
  const favoriteCount = records.filter((item) => Boolean(item.favorite)).length
  const stylizedCount = records.filter(recordHasStylized).length
  const sampleCount = records.filter((item) => Boolean(item.isSample)).length
  const hasFullDay = Array.from(dateMap.values()).some((count) => count >= 3)

  let personaTitle = '初遇食光旅人'
  let personaSubtitle = '从第一张餐桌照片开始，把三餐变成翻得开的温柔日历'
  if (totalMeals >= 12) {
    personaTitle = '生活风味诗人'
    personaSubtitle = '一蔬一饭皆有回响，你把寻常日子过成了热气腾腾的诗'
  } else if (totalMeals >= 5) {
    personaTitle = '一餐一饭收藏家'
    personaSubtitle = '已经攒下不少餐桌瞬间，每次翻看都是味蕾的小旅行'
  } else if (totalMeals >= 1) {
    personaTitle = '暖系食光记录者'
    personaSubtitle = '认真吃饭的人，总能在平凡日常里尝出甜味 ♡'
  }

  const slotDistribution = MEAL_SLOTS.map((slot) => {
    const count = slotCounts[slot.key] || 0
    const percent = totalMeals ? Math.round((count / totalMeals) * 100) : 0
    return {
      key: slot.key,
      label: slot.label,
      emoji: slot.emoji,
      count,
      percent
    }
  })

  const topMoods = MOOD_OPTIONS
    .map((item) => ({ ...item, count: moodCounts.get(item.key) || 0 }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)

  const topScenes = SCENE_OPTIONS
    .map((item) => ({ ...item, count: sceneCounts.get(item.key) || 0 }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)

  const foodOverview = FOOD_TAG_OPTIONS.map((item) => ({
    ...item,
    count: foodCounts.get(item.key) || 0
  }))

  const stamps = [
    {
      key: 'sunrise',
      emoji: '🌅',
      title: '晨光第一餐',
      desc: '记录过至少 1 次温暖早餐',
      unlocked: slotCounts.breakfast > 0
    },
    {
      key: 'chef',
      emoji: '🍳',
      title: '烟火小厨神',
      desc: '盖下过「自己做」下厨印章',
      unlocked: (sceneCounts.get('homemade') || 0) > 0
    },
    {
      key: 'poet',
      emoji: '✍️',
      title: '味蕾写信人',
      desc: '为餐食写下过手账小记',
      unlocked: noteCount > 0
    },
    {
      key: 'beloved',
      emoji: '💖',
      title: '偏爱珍藏家',
      desc: '点亮过「偏爱这餐」小红心',
      unlocked: favoriteCount > 0
    },
    {
      key: 'fullDay',
      emoji: '🍱',
      title: '三餐圆满日',
      desc: '在任意一天记录满 3 餐食光',
      unlocked: hasFullDay
    },
    {
      key: 'artist',
      emoji: '🎨',
      title: '画风魔法师',
      desc: '拥有 AI 风格化回忆画作',
      unlocked: stylizedCount > 0
    }
  ]

  return {
    totalMeals,
    totalDays,
    noteCount,
    favoriteCount,
    stylizedCount,
    sampleCount,
    personaTitle,
    personaSubtitle,
    slotDistribution,
    topMoods,
    topScenes,
    foodOverview,
    stamps,
    unlockedStampCount: stamps.filter((item) => item.unlocked).length
  }
}

function shiftDateKey(baseDateKey, offsetDays) {
  const [year, month, day] = baseDateKey.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  date.setDate(date.getDate() + offsetDays)
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function seedSampleRecords(todayKey) {
  const state = readState()
  const yesterday = shiftDateKey(todayKey, -1)
  const twoDaysAgo = shiftDateKey(todayKey, -2)
  const now = Date.now()

  const samples = [
    {
      dateKey: todayKey,
      slotKey: 'breakfast',
      imagePath: '/assets/meal-breakfast.png',
      stylizedImage: '/assets/meal-breakfast.png',
      style: '插画',
      title: '牛油果太阳蛋烤吐司 & 热拿铁',
      note: '阳光洒在餐桌上，流心蛋配拉花拿铁，开启心情超好的一天 ☀️',
      mood: 'healing',
      sceneTags: ['homemade', 'solo'],
      foodTags: ['grain', 'protein', 'veggie', 'soup'],
      favorite: true
    },
    {
      dateKey: todayKey,
      slotKey: 'lunch',
      imagePath: '/assets/meal-lunch.png',
      stylizedImage: '/assets/meal-lunch.png',
      style: '黏土',
      title: '香煎鸡胸缤纷田园能量碗',
      note: '中午吃得清爽缤纷，松子仁特别香，下午工作完全不犯困！',
      mood: 'fresh',
      sceneTags: ['dinein', 'friends'],
      foodTags: ['protein', 'veggie'],
      favorite: false
    },
    {
      dateKey: yesterday,
      slotKey: 'breakfast',
      imagePath: '/assets/meal-breakfast.png',
      stylizedImage: '/assets/meal-breakfast.png',
      style: '插画',
      title: '全麦煎蛋早安套餐',
      note: '早起十分钟给自己做的热乎早餐 ♡',
      mood: 'satisfied',
      sceneTags: ['homemade'],
      foodTags: ['grain', 'protein'],
      favorite: false
    },
    {
      dateKey: yesterday,
      slotKey: 'dinner',
      imagePath: '/assets/meal-dinner.png',
      stylizedImage: '/assets/meal-dinner.png',
      style: '漫画',
      title: '照烧豆腐时蔬藜麦暖食碗',
      note: '烤西葫芦和西兰花吸满了酱汁，傍晚慢悠悠吃完超踏实。',
      mood: 'cozy',
      sceneTags: ['homemade', 'family'],
      foodTags: ['protein', 'veggie', 'grain'],
      favorite: true
    },
    {
      dateKey: yesterday,
      slotKey: 'lateNight',
      imagePath: '/assets/meal-late-night.png',
      stylizedImage: '/assets/meal-late-night.png',
      style: '黏土',
      title: '星月杯肉桂热可可 & チョコ曲奇',
      note: '追完喜欢的电影，捧着月亮马克杯奖励自己两块脆曲奇 ✨',
      mood: 'chill',
      sceneTags: ['solo'],
      foodTags: ['soup', 'sweet'],
      favorite: true
    },
    {
      dateKey: twoDaysAgo,
      slotKey: 'lunch',
      imagePath: '/assets/meal-lunch.png',
      stylizedImage: '/assets/meal-lunch.png',
      style: '插画',
      title: '轻盈田园烤鸡沙拉碗',
      note: '和同事一起发现的街角宝藏轻食小店，配色太治愈啦。',
      mood: 'surprise',
      sceneTags: ['dinein', 'friends'],
      foodTags: ['veggie', 'protein'],
      favorite: false
    }
  ]

  let added = 0
  samples.forEach((sample, idx) => {
    const exists = state.records.some((r) => r.dateKey === sample.dateKey && r.slotKey === sample.slotKey)
    if (exists) return
    const ts = now - idx * 3600 * 1000
    state.records.push({
      id: createId(`sample-${sample.slotKey}`),
      dateKey: sample.dateKey,
      slotKey: sample.slotKey,
      imagePath: sample.imagePath,
      imageManaged: false,
      style: sample.style,
      createdAt: ts,
      updatedAt: ts,
      title: sample.title,
      note: sample.note,
      mood: sample.mood,
      sceneTags: sample.sceneTags,
      foodTags: sample.foodTags,
      favorite: sample.favorite,
      isSample: true,
      stylizationTask: {
        id: createId('stylization'),
        status: 'completed',
        startedAt: ts,
        completedAt: ts,
        error: ''
      },
      stylizedImage: sample.stylizedImage,
      stylizedImageManaged: false,
      isMock: true,
      remote: null
    })
    added += 1
  })

  if (added) writeState(state)
  return added
}

function clearSampleRecords() {
  const state = readState()
  const before = state.records.length
  state.records = state.records.filter((record) => !record.isSample)
  writeState(state)
  return before - state.records.length
}

function formatExportText() {
  const records = readState().records.slice()
  if (!records.length) return ''
  const slotOrder = { breakfast: 0, lunch: 1, dinner: 2, lateNight: 3 }
  const slotLabels = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', lateNight: '夜宵' }
  records.sort((a, b) => {
    if (a.dateKey !== b.dateKey) return a.dateKey < b.dateKey ? 1 : -1
    return (slotOrder[a.slotKey] ?? 9) - (slotOrder[b.slotKey] ?? 9)
  })
  const grouped = new Map()
  records.forEach((record) => {
    if (!grouped.has(record.dateKey)) grouped.set(record.dateKey, [])
    grouped.get(record.dateKey).push(record)
  })
  const lines = ['食光日记 · 记录备份', `导出日期：${new Date().toISOString().slice(0, 10)}`, '']
  for (const [dateKey, dayRecords] of grouped.entries()) {
    lines.push(`【${dateKey}】`)
    dayRecords.forEach((record) => {
      const slotName = slotLabels[record.slotKey] || record.slotKey
      const modeLabel = record.stylizedImage && record.stylizationTask.status === 'completed'
        ? `${record.style}风格`
        : '原始照片'
      const moodMeta = getMoodMeta(record.mood)
      const favMark = record.favorite ? ' ♥' : ''
      const titlePart = record.title ? ` · ${record.title}` : ''
      const moodPart = moodMeta ? ` [${moodMeta.emoji}${moodMeta.label}]` : ''
      lines.push(`- ${slotName}${titlePart}（${modeLabel}）${moodPart}${favMark}`)
      if (record.note && record.note.trim()) {
        lines.push(`  小记：${record.note.trim()}`)
      }
    })
    lines.push('')
  }
  return lines.join('\n').trim()
}

function setStylePreference(style) {
  if (!STYLE_OPTIONS.includes(style)) return
  const state = readState()
  state.stylePreference = style
  writeState(state)
}

function getStylePreference() {
  return readState().stylePreference || '插画'
}

function getDayRecap(dateKey) {
  finishPendingRecords()
  const records = getRecords(dateKey)
  return {
    dateKey,
    records,
    recordedMeals: records.length
  }
}

function shouldShowAutomaticRecap(todayDateKey, recapDateKey) {
  const state = readState()
  return state.lastAutomaticRecapDateKey !== todayDateKey &&
    state.records.some((record) => !record.isSample && record.dateKey === recapDateKey)
}

function markAutomaticRecapShown(todayDateKey) {
  const state = readState()
  state.lastAutomaticRecapDateKey = todayDateKey
  writeState(state)
}

function getDatesWithRecords() {
  return [...new Set(readState().records.map((record) => record.dateKey))].sort().reverse()
}

function getSlots(dateKey) {
  finishPendingRecords()
  const records = readState().records.filter((record) => record.dateKey === dateKey)
  return MEAL_SLOTS.map((slot) => ({ ...slot, record: records.find((record) => record.slotKey === slot.key) || null }))
}

module.exports = {
  DRINK_TYPES,
  FOOD_TAG_OPTIONS,
  MAX_HYDRATION_CUPS,
  MAX_NOTE_LENGTH,
  MAX_TITLE_LENGTH,
  MEAL_INSPIRATIONS,
  MEAL_SLOTS,
  MOOD_OPTIONS,
  NOTE_PROMPTS,
  SCENE_OPTIONS,
  STYLE_OPTIONS,
  applyTaskResult,
  clearAllRecords,
  clearSampleRecords,
  createRecord,
  decorateRecordMeta,
  deleteRecord,
  drawMealInspiration,
  failTask,
  finishPendingRecords,
  formatExportText,
  getAllRecords,
  getDailyLog,
  getDatesWithRecords,
  getDayRecap,
  getDietaryGentleHint,
  getFoodTagMeta,
  getInsightsSummary,
  getMoodMeta,
  getRecord,
  getRecordById,
  getRecords,
  getSceneMeta,
  getSlots,
  getStorageSummary,
  getStylePreference,
  markAutomaticRecapShown,
  retryStylization,
  seedSampleRecords,
  setDailyHydration,
  setStylePreference,
  shouldShowAutomaticRecap,
  toggleFavorite,
  updateRecord,
  _test: { LEGACY_STORAGE_KEY, MOCK_DELAY_MS, STORAGE_KEY, normalizeState }
}
