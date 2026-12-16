import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import {
  appendUserMessageIfNotDuplicate,
  buildAssistantChatPayload,
  clearAssistantThreadState,
  collapseConsecutiveDuplicateUserMessages,
  compactAssistantThreadState,
  createEmptyAssistantThreadState,
  getAssistantStorageKey,
  getAssistantWorkspaceKey,
  loadAssistantThreadState,
  MAX_STORED_ASSISTANT_MESSAGES,
  parsePersistedAssistantState,
  sanitizeUtf16Text,
  saveAssistantThreadState,
  type AssistantThreadState,
  type PersistedChatMessage,
} from './assistantStorage.ts';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

const originalWindow = (globalThis as { window?: unknown }).window;

afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = originalWindow;
  }
});

test('assistantStorage: يحفظ المحادثة والمسودات والإجراءات المنفذة ويستعيدها بعد إعادة الفتح', () => {
  const storage = createMemoryStorage();
  (globalThis as { window?: unknown }).window = { localStorage: storage };

  const state: AssistantThreadState = {
    messages: [
      { id: 'm1', role: 'user', text: 'جهزلي رسالة لأحمد', createdAt: 1000 },
      {
        id: 'm2',
        role: 'assistant',
        text: 'تم تجهيز الرسالة.',
        whatsappDrafts: [
          {
            customerName: 'أحمد',
            targetType: 'customer',
            recordId: 'cust_1',
            title: 'نظارتك جاهزة',
            message: 'أهلاً يا أحمد',
          },
        ],
        suggestedActions: [
          {
            type: 'open_invoice',
            autoExecute: false,
            label: 'فتح الفاتورة',
            recordId: 'cust_1',
            targetPage: '',
            nextStage: 0,
          },
        ],
        sources: [
          {
            title: 'تقرير سوق البصريات',
            url: 'https://example.com/optics-report',
            domain: 'example.com',
          },
          {
            title: 'رابط غير آمن',
            url: 'javascript:alert(1)',
            domain: 'bad',
          },
        ],
        searchQueries: ['سوق النظارات مصر'],
        createdAt: 2000,
      },
    ],
    draftEdits: { 'wa:m2:0': 'أهلاً يا أحمد نظارتك جاهزة اليوم' },
    executedActions: { 'act:m2:0': true },
    executedResults: { 'act:m2:0': { id: 'cust_1', label: 'فاتورة أحمد', kind: 'customer' } },
    selectedTargetKey: 'c:cust_1',
    olderMemory: '- المستخدم: تذكير بموعد كريم',
  };

  saveAssistantThreadState(state, 'uid_123');
  const loaded = loadAssistantThreadState('uid_123');

  assert.equal(loaded.messages.length, 2);
  assert.equal(loaded.messages[0].text, 'جهزلي رسالة لأحمد');
  assert.equal(loaded.messages[1].sources?.length, 1);
  assert.equal(loaded.messages[1].sources?.[0]?.url, 'https://example.com/optics-report');
  assert.deepEqual(loaded.messages[1].searchQueries, ['سوق النظارات مصر']);
  assert.equal(loaded.draftEdits['wa:m2:0'], 'أهلاً يا أحمد نظارتك جاهزة اليوم');
  assert.equal(loaded.executedActions['act:m2:0'], true);
  assert.equal(loaded.executedResults['act:m2:0']?.id, 'cust_1');
  assert.equal(loaded.selectedTargetKey, 'c:cust_1');
  assert.match(loaded.olderMemory, /كريم/);
});

test('assistantStorage: ينقل محادثة local تلقائياً إلى حساب المستخدم بعد تسجيل الدخول', () => {
  const storage = createMemoryStorage();
  (globalThis as { window?: unknown }).window = { localStorage: storage };

  const localState = createEmptyAssistantThreadState();
  localState.messages = [{ id: 'm_pre', role: 'user', text: 'سؤال قبل تسجيل الدخول' }];
  saveAssistantThreadState(localState, null);

  const loadedForUser = loadAssistantThreadState('admin_uid');
  assert.equal(loadedForUser.messages.length, 1);
  assert.equal(loadedForUser.messages[0].text, 'سؤال قبل تسجيل الدخول');
  assert.ok(storage.getItem(getAssistantWorkspaceKey('admin_uid')));

  clearAssistantThreadState('admin_uid');
  assert.equal(loadAssistantThreadState('admin_uid').messages.length, 0);
});

test('assistantStorage: يضغط الرسائل الزائدة عن الحد في ذاكرة متراكمة ويحتفظ بأحدث الرسائل ومفاتيحها', () => {
  const many: PersistedChatMessage[] = [];
  for (let i = 0; i < MAX_STORED_ASSISTANT_MESSAGES + 4; i++) {
    many.push({
      id: `id_${i}`,
      role: i % 2 === 0 ? 'user' : 'assistant',
      text: `رسالة رقم ${i}`,
    });
  }

  const compacted = compactAssistantThreadState({
    messages: many,
    draftEdits: {
      'wa:id_0:0': 'قديم',
      [`wa:id_${MAX_STORED_ASSISTANT_MESSAGES + 3}:0`]: 'حديث',
    },
    executedActions: {
      'act:id_1:0': true,
      [`act:id_${MAX_STORED_ASSISTANT_MESSAGES + 2}:0`]: true,
    },
    executedResults: {},
    selectedTargetKey: '',
    olderMemory: '',
  });

  assert.equal(compacted.messages.length, MAX_STORED_ASSISTANT_MESSAGES);
  assert.equal(compacted.messages[0].id, 'id_4');
  assert.equal(compacted.draftEdits['wa:id_0:0'], undefined);
  assert.equal(compacted.draftEdits[`wa:id_${MAX_STORED_ASSISTANT_MESSAGES + 3}:0`], 'حديث');
  assert.equal(compacted.executedActions['act:id_1:0'], undefined);
  assert.equal(compacted.executedActions[`act:id_${MAX_STORED_ASSISTANT_MESSAGES + 2}:0`], true);
  assert.match(compacted.olderMemory, /رسالة رقم 0/);
  assert.match(compacted.olderMemory, /رسالة رقم 3/);
});

test('assistantStorage: يبني حمولة المحادثة بإرسال آخر 16 رسالة مع ملخص الأقدم للذاكرة', () => {
  const messages: PersistedChatMessage[] = Array.from({ length: 20 }, (_, i) => ({
    id: `m_${i}`,
    role: i % 2 === 0 ? 'user' : 'assistant',
    text: `محتوى ${i}`,
  }));

  const payload = buildAssistantChatPayload(messages, '- المستخدم: مينا عايز عدسة بلوكت', 16);
  assert.equal(payload.messages.length, 16);
  assert.equal(payload.messages[0].text, 'محتوى 4');
  assert.equal(payload.messages[15].text, 'محتوى 19');
  assert.match(payload.memory, /مينا عايز عدسة بلوكت/);
  assert.match(payload.memory, /محتوى 0/);
  assert.match(payload.memory, /محتوى 3/);
});

test('assistantStorage: يدمج رسائل المستخدم المكررة المتتالية عند الفشل وإعادة الإرسال', () => {
  const payload = buildAssistantChatPayload([
    { role: 'user', text: 'حلل سوق سمنود' },
    { role: 'assistant', text: 'إليك التحليل.' },
    { role: 'user', text: 'حليلي سوق مصر' },
    { role: 'user', text: 'حليلي سوق مصر' },
    { role: 'user', text: 'ازيك' },
    { role: 'user', text: 'ازيك' },
  ]);
  assert.deepEqual(payload.messages, [
    { role: 'user', text: 'حلل سوق سمنود' },
    { role: 'assistant', text: 'إليك التحليل.' },
    { role: 'user', text: 'حليلي سوق مصر' },
    { role: 'user', text: 'ازيك' },
  ]);
});

test('assistantStorage: يتجاهل البيانات التالفة بأمان', () => {
  const parsed = parsePersistedAssistantState('{invalid json');
  const empty = createEmptyAssistantThreadState();
  assert.deepEqual(parsed.messages, empty.messages);
  assert.deepEqual(parsed.draftEdits, empty.draftEdits);
  assert.deepEqual(parsed.executedActions, empty.executedActions);
  assert.deepEqual(parsed.executedResults, empty.executedResults);
  assert.equal(parsed.selectedTargetKey, empty.selectedTargetKey);
  assert.equal(parsed.olderMemory, empty.olderMemory);
  assert.equal(parsed.title, empty.title);
});

test('assistantStorage: ينظف الفقاعات المكررة المخزنة سابقاً ويمنع التكرار عند إعادة المحاولة', () => {
  const legacyRaw = JSON.stringify({
    messages: [
      { id: '1', role: 'user', text: 'حليلي سوق مصر' },
      { id: '2', role: 'user', text: 'حليلي سوق مصر' },
      { id: '3', role: 'user', text: 'ازيك' },
      { id: '4', role: 'user', text: 'ازيك' },
      { id: '5', role: 'user', text: 'ازيك' },
    ],
  });

  const loaded = parsePersistedAssistantState(legacyRaw);
  assert.deepEqual(
    loaded.messages.map((m) => m.text),
    ['حليلي سوق مصر', 'ازيك'],
  );

  const afterRetry = appendUserMessageIfNotDuplicate(
    loaded.messages,
    { id: '6', role: 'user', text: 'ازيك' },
    { isRetry: true },
  );
  assert.equal(afterRetry.length, 2);

  const afterDistinct = appendUserMessageIfNotDuplicate(
    afterRetry,
    { id: '7', role: 'user', text: 'كم مبيعات النهاردة؟' },
  );
  assert.equal(afterDistinct.length, 3);
  assert.equal(afterDistinct[2].text, 'كم مبيعات النهاردة؟');

  const collapsed = collapseConsecutiveDuplicateUserMessages([
    { id: 'a', role: 'user', text: 'ازيك' },
    { id: 'b', role: 'assistant', text: 'أهلاً' },
    { id: 'c', role: 'user', text: 'ازيك' },
  ]);
  assert.equal(collapsed.length, 3);
});

test('assistantStorage: يصلح الـ UTF-16 surrogates المقطوعة عند القص', () => {
  const broken = 'مرحبا \uD83D عالم \uDC00!';
  const cleaned = sanitizeUtf16Text(broken);
  assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(cleaned), false);
});

