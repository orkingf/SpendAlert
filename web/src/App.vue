<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { CloudLedgerApi } from "./api";
import { auth, cloudbaseConfigured, hasViewerSession, signOut } from "./cloudbase";
import { DemoLedgerApi } from "./demo-api";
import type {
  Device,
  EventFilters,
  EventPatch,
  EventRevision,
  EventType,
  LedgerApi,
  PaymentEvent,
  ReviewStatus,
  Summary,
} from "./types";
import {
  dashboardRanges,
  formatDateTime,
  formatFen,
  healthState,
  shanghaiDateParts,
} from "./utils";

const demoMode = import.meta.env.VITE_DEMO_MODE === "true";
const api: LedgerApi = demoMode ? new DemoLedgerApi() : new CloudLedgerApi();

const booting = ref(true);
const authenticated = ref(demoMode);
const loading = ref(false);
const errorMessage = ref("");
const loginEmail = ref("");
const loginCode = ref("");
const verification = ref<any>(null);
const codeSent = ref(false);
const loginBusy = ref(false);

const events = ref<PaymentEvent[]>([]);
const devices = ref<Device[]>([]);
const todaySummary = ref<Summary | null>(null);
const monthSummary = ref<Summary | null>(null);
const nextCursor = ref<string | null>(null);

const dateParts = shanghaiDateParts();
const filters = reactive({
  from: `${dateParts.year}-${dateParts.month}-01`,
  to: "",
  platform: "",
  eventType: "",
  reviewStatus: "",
  deviceId: "",
});

const selectedEvent = ref<PaymentEvent | null>(null);
const editForm = reactive({
  merchant: "",
  amountYuan: "",
  eventType: "payment" as EventType,
  reviewStatus: "confirmed" as ReviewStatus,
});
const savingEvent = ref(false);
const revisions = ref<EventRevision[]>([]);
const revisionsLoading = ref(false);

const pairing = ref<{ code: string; expires_at: string } | null>(null);
const pairingBusy = ref(false);

const activeDevices = computed(() => devices.value.filter((device) => !device.revokedAt));

const eventTypeLabel: Record<EventType, string> = {
  payment: "支出",
  refund: "退款",
  income: "收款",
};

const platformLabel = {
  alipay: "支付宝",
  wechat: "微信",
};

function asApiRange() {
  const range: Pick<EventFilters, "from" | "to"> = {};
  if (filters.from) {
    range.from = new Date(`${filters.from}T00:00:00+08:00`).toISOString();
  }
  if (filters.to) {
    range.to = new Date(`${filters.to}T23:59:59.999+08:00`).toISOString();
  }
  return range;
}

async function loadDashboard(resetEvents = true) {
  loading.value = true;
  errorMessage.value = "";
  try {
    const ranges = dashboardRanges();
    const queryRange = asApiRange();
    const eventFilters: EventFilters = { ...queryRange, limit: 30 };
    if (filters.platform) {
      eventFilters.platform =
        filters.platform as NonNullable<EventFilters["platform"]>;
    }
    if (filters.eventType) {
      eventFilters.event_type =
        filters.eventType as NonNullable<EventFilters["event_type"]>;
    }
    if (filters.reviewStatus) {
      eventFilters.review_status =
        filters.reviewStatus as NonNullable<EventFilters["review_status"]>;
    }
    if (filters.deviceId) eventFilters.device_id = filters.deviceId;
    if (!resetEvents && nextCursor.value) eventFilters.cursor = nextCursor.value;
    const [today, month, deviceList, eventPage] = await Promise.all([
      api.getSummary(ranges.today.from, ranges.today.to),
      api.getSummary(ranges.month.from, ranges.month.to),
      api.listDevices(),
      api.listEvents(eventFilters),
    ]);
    todaySummary.value = today;
    monthSummary.value = month;
    devices.value = deviceList;
    events.value = resetEvents ? eventPage.items : [...events.value, ...eventPage.items];
    nextCursor.value = eventPage.next_cursor;
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "加载失败，请稍后重试。";
  } finally {
    loading.value = false;
  }
}

async function sendCode() {
  if (!auth || !loginEmail.value.trim()) return;
  loginBusy.value = true;
  errorMessage.value = "";
  try {
    const result = await (auth as any).signInWithOtp({
      email: loginEmail.value.trim(),
      options: { shouldCreateUser: false },
    });
    if (result.error) throw new Error(result.error.message);
    verification.value = result.data;
    codeSent.value = true;
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "验证码发送失败。";
  } finally {
    loginBusy.value = false;
  }
}

async function verifyCode() {
  if (!verification.value?.verifyOtp || !loginCode.value.trim()) return;
  loginBusy.value = true;
  errorMessage.value = "";
  try {
    const result = await verification.value.verifyOtp({ token: loginCode.value.trim() });
    if (result.error) throw new Error(result.error.message);
    authenticated.value = true;
    await loadDashboard();
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "验证码无效。";
  } finally {
    loginBusy.value = false;
  }
}

async function logout() {
  await signOut();
  authenticated.value = false;
  events.value = [];
}

async function openEvent(event: PaymentEvent) {
  selectedEvent.value = event;
  editForm.merchant = event.effective.merchant ?? "";
  editForm.amountYuan = (event.effective.amountFen / 100).toFixed(2);
  editForm.eventType = event.effective.eventType;
  editForm.reviewStatus = event.reviewStatus;
  revisions.value = [];
  revisionsLoading.value = true;
  try {
    revisions.value = await api.listRevisions(event.eventId);
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : "修改历史加载失败。";
  } finally {
    revisionsLoading.value = false;
  }
}

async function saveEvent() {
  if (!selectedEvent.value) return;
  const amountText = editForm.amountYuan.trim();
  const amount = Number(amountText);
  if (
    !/^\d+(?:\.\d{1,2})?$/.test(amountText) ||
    !Number.isFinite(amount) ||
    amount <= 0
  ) {
    errorMessage.value = "请输入最多两位小数的有效金额。";
    return;
  }
  savingEvent.value = true;
  try {
    const patch: EventPatch = {
      amount_fen: Math.round(amount * 100),
      merchant: editForm.merchant.trim() || null,
      event_type: editForm.eventType,
      review_status: editForm.reviewStatus,
    };
    const updated = await api.patchEvent(selectedEvent.value.eventId, patch);
    events.value = events.value.map((event) =>
      event.eventId === updated.eventId ? updated : event,
    );
    selectedEvent.value = updated;
    revisions.value = await api.listRevisions(updated.eventId);
    await loadDashboard();
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "保存失败。";
  } finally {
    savingEvent.value = false;
  }
}

async function quickReview(event: PaymentEvent, reviewStatus: ReviewStatus) {
  try {
    const updated = await api.patchEvent(event.eventId, { review_status: reviewStatus });
    events.value = events.value.map((item) =>
      item.eventId === updated.eventId ? updated : item,
    );
    await loadDashboard();
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "操作失败。";
  }
}

async function deleteSelectedEvent() {
  if (!selectedEvent.value || !window.confirm("删除后账目本体会移除，但删除审计仍会保留。继续吗？")) {
    return;
  }
  try {
    await api.deleteEvent(selectedEvent.value.eventId);
    selectedEvent.value = null;
    await loadDashboard();
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "删除失败。";
  }
}

async function createPairingCode() {
  pairingBusy.value = true;
  errorMessage.value = "";
  try {
    pairing.value = await api.createPairingCode();
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "配对码生成失败。";
  } finally {
    pairingBusy.value = false;
  }
}

async function renameDevice(device: Device) {
  const name = window.prompt("设备名称", device.name)?.trim();
  if (!name || name === device.name) return;
  try {
    const updated = await api.renameDevice(device.id, name);
    devices.value = devices.value.map((item) => (item.id === updated.id ? updated : item));
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "重命名失败。";
  }
}

async function revokeDevice(device: Device) {
  if (!window.confirm(`撤销“${device.name}”后，该手机将无法继续上传。继续吗？`)) return;
  try {
    await api.revokeDevice(device.id);
    await loadDashboard();
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : "撤销失败。";
  }
}

onMounted(async () => {
  if (!demoMode && cloudbaseConfigured) {
    try {
      authenticated.value = await hasViewerSession();
    } catch {
      authenticated.value = false;
    }
  }
  booting.value = false;
  if (authenticated.value) await loadDashboard();
});
</script>

<template>
  <div class="site-shell">
    <header class="topbar">
      <a class="brand" href="#" aria-label="共同账本首页">
        <span class="brand-mark" aria-hidden="true">共</span>
        <span>
          <strong>共同账本</strong>
          <small>消费提醒</small>
        </span>
      </a>
      <div class="topbar-actions">
        <span v-if="demoMode" class="demo-badge">演示数据</span>
        <button v-if="authenticated && !demoMode" class="text-button" @click="logout">
          退出登录
        </button>
      </div>
    </header>

    <main v-if="booting" class="center-state" aria-live="polite">
      <span class="loader" aria-hidden="true"></span>
      <p>正在确认安全会话…</p>
    </main>

    <main v-else-if="!authenticated" class="login-layout">
      <section class="login-story">
        <p class="eyebrow">A → B · 私密共享</p>
        <h1>每一笔消费，<br />都在彼此看得见的地方。</h1>
        <p class="story-copy">
          从 A 的 OPPO 手机获取支付通知，在几分钟内整理成清楚、克制的共同账本。
          通知原文只留在手机，网页只看必要账目信息。
        </p>
        <div class="privacy-promise">
          <span aria-hidden="true">◎</span>
          <p><strong>辅助记录，不替代官方账单</strong>系统能发现同步异常，但无法判断支付 App 是否根本没有发通知。</p>
        </div>
      </section>

      <section class="login-card" aria-labelledby="login-heading">
        <p class="step-label">B 端访问</p>
        <h2 id="login-heading">邮箱验证码登录</h2>
        <p>仅预先获准的邮箱可以查看这本账。</p>

        <div v-if="!cloudbaseConfigured" class="config-warning" role="alert">
          尚未配置 CloudBase 环境。请先填写部署环境变量，或以
          <code>VITE_DEMO_MODE=true</code> 启动本地演示。
        </div>

        <form v-else-if="!codeSent" @submit.prevent="sendCode">
          <label for="email">邮箱</label>
          <input
            id="email"
            v-model="loginEmail"
            type="email"
            autocomplete="email"
            placeholder="b@example.com"
            required
          />
          <button class="primary-button" type="submit" :disabled="loginBusy">
            {{ loginBusy ? "正在发送…" : "发送 6 位验证码" }}
          </button>
        </form>

        <form v-else @submit.prevent="verifyCode">
          <label for="otp">邮箱中的验证码</label>
          <input
            id="otp"
            v-model="loginCode"
            inputmode="numeric"
            autocomplete="one-time-code"
            maxlength="6"
            placeholder="000000"
            required
          />
          <button class="primary-button" type="submit" :disabled="loginBusy">
            {{ loginBusy ? "正在验证…" : "安全登录" }}
          </button>
          <button class="text-button full-width" type="button" @click="codeSent = false">
            更换邮箱
          </button>
        </form>
        <p v-if="errorMessage" class="error-message" role="alert">{{ errorMessage }}</p>
      </section>
    </main>

    <main v-else class="dashboard">
      <section class="dashboard-heading">
        <div>
          <p class="eyebrow">Asia / Shanghai</p>
          <h1>今天，一目了然。</h1>
          <p>记录来自手机通知；金额汇总不包含已忽略项目。</p>
        </div>
        <button class="secondary-button" :disabled="pairingBusy" @click="createPairingCode">
          <span aria-hidden="true">＋</span>
          配对新手机
        </button>
      </section>

      <div v-if="errorMessage" class="dashboard-error" role="alert">
        <span>{{ errorMessage }}</span>
        <button aria-label="关闭错误提示" @click="errorMessage = ''">×</button>
      </div>

      <section class="summary-grid" aria-label="账目摘要">
        <article class="summary-card primary-summary">
          <p>今日支出</p>
          <strong>{{ formatFen(todaySummary?.paymentFen ?? 0) }}</strong>
          <small>共 {{ todaySummary?.recordCount ?? 0 }} 条有效记录</small>
        </article>
        <article class="summary-card">
          <p>本月净支出</p>
          <strong>{{ formatFen(monthSummary?.netExpenseFen ?? 0) }}</strong>
          <small>支出减去退款</small>
        </article>
        <article class="summary-card">
          <p>本月退款</p>
          <strong class="positive">{{ formatFen(monthSummary?.refundFen ?? 0) }}</strong>
          <small>单独列示，不与收款混合</small>
        </article>
        <article class="summary-card">
          <p>本月收款</p>
          <strong>{{ formatFen(monthSummary?.incomeFen ?? 0) }}</strong>
          <small>{{ monthSummary?.unreviewedCount ?? 0 }} 条待确认</small>
        </article>
      </section>

      <section class="device-section">
        <div class="section-heading">
          <div>
            <p class="eyebrow">同步健康</p>
            <h2>手机是否在正常说话</h2>
          </div>
          <p class="section-note">
            这里只能判断上传链路，不能发现未产生的支付通知。
          </p>
        </div>
        <div v-if="devices.length" class="device-grid">
          <article v-for="device in devices" :key="device.id" class="device-card">
            <div class="device-card-head">
              <div class="phone-glyph" aria-hidden="true"></div>
              <div>
                <h3>{{ device.name }}</h3>
                <span :class="['status-pill', healthState(device).tone]">
                  {{ healthState(device).label }}
                </span>
              </div>
              <button class="overflow-button" aria-label="重命名设备" @click="renameDevice(device)">
                ···
              </button>
            </div>
            <dl>
              <div>
                <dt>最后在线</dt>
                <dd>{{ formatDateTime(device.lastSeenAt) }}</dd>
              </div>
              <div>
                <dt>待传队列</dt>
                <dd>{{ device.pendingCount }} 条</dd>
              </div>
              <div>
                <dt>解析规则</dt>
                <dd>{{ device.parserVersion }}</dd>
              </div>
            </dl>
            <p v-if="device.lastErrorCode" class="device-error">
              最近错误：{{ device.lastErrorCode }}
            </p>
            <button
              v-if="!device.revokedAt"
              class="danger-link"
              @click="revokeDevice(device)"
            >
              撤销设备
            </button>
          </article>
        </div>
        <div v-else class="empty-device">
          <span aria-hidden="true">⌁</span>
          <p>还没有配对手机。生成配对码后，在 A 的 Android App 中输入即可。</p>
        </div>
      </section>

      <section class="ledger-section">
        <div class="section-heading ledger-heading">
          <div>
            <p class="eyebrow">账目明细</p>
            <h2>每一笔，都留有来路</h2>
          </div>
          <span class="record-count">{{ events.length }} 条</span>
        </div>

        <form class="filters" @submit.prevent="loadDashboard()">
          <label>
            <span>开始日期</span>
            <input v-model="filters.from" type="date" />
          </label>
          <label>
            <span>结束日期</span>
            <input v-model="filters.to" type="date" />
          </label>
          <label>
            <span>平台</span>
            <select v-model="filters.platform">
              <option value="">全部平台</option>
              <option value="alipay">支付宝</option>
              <option value="wechat">微信</option>
            </select>
          </label>
          <label>
            <span>类型</span>
            <select v-model="filters.eventType">
              <option value="">全部类型</option>
              <option value="payment">支出</option>
              <option value="refund">退款</option>
              <option value="income">收款</option>
            </select>
          </label>
          <label>
            <span>审核</span>
            <select v-model="filters.reviewStatus">
              <option value="">全部状态</option>
              <option value="unreviewed">待确认</option>
              <option value="confirmed">已确认</option>
              <option value="ignored">已忽略</option>
            </select>
          </label>
          <button class="filter-button" type="submit" :disabled="loading">筛选</button>
        </form>

        <div class="ledger-table" :class="{ loading }">
          <div class="ledger-row ledger-header" aria-hidden="true">
            <span>时间 / 平台</span>
            <span>商户</span>
            <span>类型</span>
            <span>状态</span>
            <span>金额</span>
            <span></span>
          </div>
          <article v-for="event in events" :key="event.eventId" class="ledger-row">
            <div class="event-source">
              <span :class="['platform-dot', event.platform]"></span>
              <span>
                <strong>{{ platformLabel[event.platform] }}</strong>
                <small>{{ formatDateTime(event.occurredAt) }}</small>
              </span>
            </div>
            <div class="merchant-cell">
              <strong>{{ event.effective.merchant || "商户待确认" }}</strong>
              <small v-if="event.possibleDuplicate">可能重复</small>
            </div>
            <span class="type-label">{{ eventTypeLabel[event.effective.eventType] }}</span>
            <div>
              <span
                :class="[
                  'review-pill',
                  event.reviewStatus === 'unreviewed' ? 'pending' : event.reviewStatus,
                ]"
              >
                {{
                  event.reviewStatus === "unreviewed"
                    ? "疑似"
                    : event.reviewStatus === "ignored"
                      ? "已忽略"
                      : "已确认"
                }}
              </span>
            </div>
            <strong
              :class="[
                'amount-cell',
                event.effective.eventType !== 'payment' ? 'positive' : '',
              ]"
            >
              {{ event.effective.eventType !== "payment" ? "+" : "−" }}
              {{ formatFen(event.effective.amountFen) }}
            </strong>
            <div class="row-actions">
              <button
                v-if="event.reviewStatus === 'unreviewed'"
                class="mini-confirm"
                aria-label="确认该记录"
                @click="quickReview(event, 'confirmed')"
              >
                ✓
              </button>
              <button class="row-open" aria-label="查看并编辑记录" @click="openEvent(event)">
                →
              </button>
            </div>
          </article>
          <div v-if="!events.length && !loading" class="empty-ledger">
            这个筛选范围内还没有记录。
          </div>
        </div>
        <button
          v-if="nextCursor"
          class="load-more"
          :disabled="loading"
          @click="loadDashboard(false)"
        >
          加载更多
        </button>
      </section>

      <footer class="dashboard-footer">
        <p>共同账本只是一盏提示灯。正式核对应以支付宝、微信官方账单为准。</p>
        <span>通知原文从不上云</span>
      </footer>
    </main>

    <div v-if="pairing" class="modal-backdrop" @click.self="pairing = null">
      <section class="modal pairing-modal" role="dialog" aria-modal="true" aria-labelledby="pair-title">
        <button class="modal-close" aria-label="关闭" @click="pairing = null">×</button>
        <p class="eyebrow">一次性设备配对</p>
        <h2 id="pair-title">在 A 的手机中输入</h2>
        <div class="pairing-code" aria-label="8 位配对码">
          {{ pairing.code.slice(0, 4) }} <span>{{ pairing.code.slice(4) }}</span>
        </div>
        <p>十分钟内有效，使用一次后立即失效。</p>
        <ol>
          <li>打开“消费提醒”Android App</li>
          <li>完成通知使用权与后台运行设置</li>
          <li>输入上方配对码并确认设备名称</li>
        </ol>
        <small>失效时间：{{ formatDateTime(pairing.expires_at) }}</small>
      </section>
    </div>

    <div v-if="selectedEvent" class="modal-backdrop" @click.self="selectedEvent = null">
      <section class="modal edit-modal" role="dialog" aria-modal="true" aria-labelledby="edit-title">
        <button class="modal-close" aria-label="关闭" @click="selectedEvent = null">×</button>
        <p class="eyebrow">修订记录</p>
        <h2 id="edit-title">{{ platformLabel[selectedEvent.platform] }} · {{ formatDateTime(selectedEvent.occurredAt) }}</h2>
        <p class="edit-note">
          原始捕获值会保留在审计记录中；云端没有通知标题或正文。
        </p>
        <div class="captured-value">
          <span>捕获值（不可修改）</span>
          <strong>
            {{ eventTypeLabel[selectedEvent.captured.eventType] }} ·
            {{ formatFen(selectedEvent.captured.amountFen) }}
          </strong>
          <small>{{ selectedEvent.captured.merchant || "商户未可靠识别" }}</small>
        </div>
        <form class="edit-form" @submit.prevent="saveEvent">
          <label>
            <span>商户</span>
            <input v-model="editForm.merchant" maxlength="80" placeholder="未知商户" />
          </label>
          <label>
            <span>金额（元）</span>
            <input v-model="editForm.amountYuan" inputmode="decimal" required />
          </label>
          <label>
            <span>类型</span>
            <select v-model="editForm.eventType">
              <option value="payment">支出</option>
              <option value="refund">退款</option>
              <option value="income">收款</option>
            </select>
          </label>
          <label>
            <span>审核状态</span>
            <select v-model="editForm.reviewStatus">
              <option value="confirmed">已确认</option>
              <option value="unreviewed">待确认</option>
              <option value="ignored">已忽略</option>
            </select>
          </label>
          <div class="modal-actions">
            <button class="danger-link" type="button" @click="deleteSelectedEvent">
              删除记录
            </button>
            <button class="primary-button compact" type="submit" :disabled="savingEvent">
              {{ savingEvent ? "保存中…" : "保存修订" }}
            </button>
          </div>
        </form>
        <section class="revision-history" aria-labelledby="revision-title">
          <h3 id="revision-title">修改历史</h3>
          <p v-if="revisionsLoading">正在加载…</p>
          <p v-else-if="revisions.length === 0">尚无人工修改。</p>
          <ol v-else>
            <li v-for="revision in revisions" :key="revision.id">
              <time>{{ formatDateTime(revision.changedAt) }}</time>
              <span>
                {{ eventTypeLabel[revision.after.effective.eventType] }} ·
                {{ formatFen(revision.after.effective.amountFen) }} ·
                {{ revision.after.effective.merchant || "未知商户" }}
              </span>
            </li>
          </ol>
        </section>
      </section>
    </div>
  </div>
</template>
