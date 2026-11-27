<script setup>
// 면접 후: 왼쪽에 AI가 만든 것(보고서 · 참고 평가 · 대화 기록)과 물은 질문, 오른쪽에 내 평가.
// 보고서는 실시간 전사 기반 초안이 먼저 오고, 사후 STT가 끝나면 보정본으로 바뀐다.
import { computed, nextTick, onMounted, ref } from 'vue'
import { Bot, FileText, ListChecks, Lock, MessagesSquare, RefreshCw, Sparkles } from 'lucide-vue-next'
import InterviewHeader from '@/components/InterviewHeader.vue'
import EmptyState from '@/components/EmptyState.vue'
import ReportView from './ReportView.vue'
import MyEvaluationPanel from './MyEvaluationPanel.vue'
import AskedQuestionsPanel from './AskedQuestionsPanel.vue'
import QuestionFeedback from './QuestionFeedback.vue'
import TranscriptPane from '@/features/room/TranscriptPane.vue'
import { interviewApi, roomApi } from '@/api/index.js'
import { useUi } from '@/stores/ui.js'
import { useAuth } from '@/stores/auth.js'
import { usePolling } from '@/lib/poll.js'
import { REPORT_BASIS, labelOf, toneOf } from '@/lib/labels.js'
import { ago } from '@/lib/format.js'
import { has, liveLocked, noEvaluation } from '@/lib/features.js'

const props = defineProps({ id: { type: [String, Number], required: true } })
const ui = useUi()
const auth = useAuth()

const interview = ref(null)
const report = ref(null)
const ai = ref(null)
const criteria = ref([])
const utterances = ref([])
const questions = ref([])
const tab = ref('report')
// 11/25 회의 반영: 평가는 이 시스템에서 받지 않는다. 면접 중에 적은 메모만 보여 준다
const memo = ref('')
// 11/18 회의 반영: AI 점수와 등급은 면접위원에게 보이지 않고 채용 담당자(관리자)만 본다. 면접위원이 AI 점수에 맞춰 평가할 수 있어서다.
const hrOnlyAi = has('feedback1118')
const showAi = has('aiEvaluation') && (!hrOnlyAi || auth.isAdmin)
// 실시간 기능이 잠긴 면접(신입 대면)은 대화 기록이 없어 보고서와 AI 평가가 없다
const locked = computed(() => liveLocked(interview.value))
const allTabs = [
  { key: 'report', label: '보고서', icon: FileText },
  { key: 'ai', label: hrOnlyAi ? 'AI 참고 평가 · 채용 담당자 전용' : 'AI 참고 평가', icon: Bot, feature: 'aiEvaluation', show: showAi, live: true },
  { key: 'talk', label: '대화 기록', icon: MessagesSquare, live: true },
  { key: 'asked', label: '물은 질문', icon: ListChecks, feature: 'questionBank' },
].filter((t) => (!t.feature || has(t.feature)) && t.show !== false) // feature: 주차별 목업에서 그 주차부터 보인다
const tabs = computed(() => allTabs.filter((t) => !locked.value || !t.live))

const reportReady = computed(() => report.value?.status === 'SUCCEEDED' && report.value.content)
const reportRunning = computed(() => !locked.value && (['PENDING', 'RUNNING'].includes(report.value?.status) || (interview.value?.roomStatus === 'ENDED' && !report.value?.status)))
const waitingRefined = computed(() => has('refinedReport') && reportReady.value && report.value.basis === 'LIVE')
const aiReady = computed(() => ai.value?.status === 'SUCCEEDED')
// 만드는 중일 때만 기다린다. 작업이 없거나(null) 실패했으면 기다리지 않는다
const aiPending = computed(() => ['PENDING', 'RUNNING'].includes(ai.value?.status))
// 평가 의견 초안(11/18 회의): 점수 없이 글만. 전사 공통 평가 양식을 받으면 그 항목에 맞춘다. 지금은 임시 항목이다.
const opinionDraft = computed(() => {
  const c = reportReady.value ? report.value.content : null
  if (!hrOnlyAi || !c) return ''
  const list = (title, xs) => (xs?.length ? [`[${title}]`, ...xs.map((x) => `- ${x}`)] : [])
  return ['[종합 의견]', c.overallComment, '', ...list('강점', c.strengths), '', ...list('보완할 점', c.concerns)].join('\n').trim()
})

async function loadAi() {
  // AI 평가는 볼 수 있는 사람만 읽는다
  const [r, a] = await Promise.all([interviewApi.report(props.id).catch(() => null), showAi ? interviewApi.aiEvaluation(props.id).catch(() => null) : null])
  const before = report.value
  report.value = r
  ai.value = a
  if (before?.basis === 'LIVE' && r?.basis === 'REFINED') {
    ui.toast('보고서가 보정본으로 갱신됐습니다.', 'ok')
    loadTalk()
  }
}
async function loadTalk() {
  if (!interview.value?.roomId) return
  utterances.value = (await roomApi.utterances(interview.value.roomId, 0)).items
}
async function load() {
  const [it, cs, qs] = await Promise.all([interviewApi.get(props.id), interviewApi.criteria(props.id), interviewApi.questions(props.id)])
  interview.value = it
  criteria.value = cs.items
  questions.value = qs.items
  await Promise.all([loadAi(), loadTalk()])
  if (noEvaluation) memo.value = (await interviewApi.myEvaluation(props.id).catch(() => null))?.memo || ''
}
onMounted(() => load().catch((e) => ui.fail(e)))
// 초안을 기다리는 동안은 자주, 보정본을 기다리는 동안은 천천히 확인한다
usePolling(loadAi, { interval: 2500, when: () => reportRunning.value || (showAi && !locked.value && aiPending.value) })
usePolling(loadAi, { interval: 10000, when: () => waitingRefined.value })

async function regenerate() {
  try {
    await interviewApi.regenerateReport(props.id)
    report.value = { ...(report.value || {}), status: 'RUNNING' }
  } catch (e) {
    ui.fail(e)
  }
}

function jump(seq) {
  tab.value = 'talk'
  nextTick(() => document.querySelector(`[data-seq-anchor="${seq}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
}
const evidence = (seqs) => utterances.value.filter((u) => seqs?.includes(u.seq))
</script>

<template>
  <div v-if="interview" class="space-y-4">
    <InterviewHeader :interview="interview" current="review" />

    <QuestionFeedback v-if="hrOnlyAi && interview.roomStatus === 'ENDED'" :interview-id="id" :questions="questions" />

    <div class="grid items-start gap-4" :class="noEvaluation && !memo ? '' : 'lg:grid-cols-[minmax(0,1fr)_360px]'">
      <section class="card min-w-0">
        <div class="flex items-center justify-between border-b border-line px-2">
          <div class="flex" role="tablist">
            <button v-for="t in tabs" :key="t.key" class="tab" :class="{ 'tab-on': tab === t.key }" role="tab" :aria-selected="tab === t.key" @click="tab = t.key">
              <component :is="t.icon" :size="16" />{{ t.label }}
            </button>
          </div>
          <div v-if="tab === 'report' && reportReady" class="flex items-center gap-2 pr-2">
            <span class="badge" :class="`tone-${toneOf(REPORT_BASIS, report.basis)}`">v{{ report.version }} · {{ labelOf(REPORT_BASIS, report.basis) }}</span>
            <span class="text-[0.8rem] text-faint">{{ ago(report.generatedAt) }}</span>
            <button class="btn btn-ghost btn-sm btn-icon" title="다시 만들기" aria-label="보고서 다시 만들기" @click="regenerate"><RefreshCw :size="15" /></button>
          </div>
        </div>

        <!-- 보고서 -->
        <div v-show="tab === 'report'" class="p-5">
          <div v-if="reportRunning && !reportReady" class="space-y-3">
            <p class="flex items-center gap-2 font-semibold text-brand"><RefreshCw :size="16" class="animate-spin" />보고서를 만드는 중입니다…</p>
            <p class="text-[0.9rem] text-sub">{{ interview.track === 'NEW_GRAD' ? noEvaluation ? '보통 1~2분 안에 초안이 나옵니다.' : '보통 1~2분 안에 초안이 나옵니다. 그동안 오른쪽에서 평가를 적어 두세요.' : '상세 보고서는 시간이 걸립니다. 다른 화면으로 가도 계속 만들어집니다.' }}</p>
            <div v-for="n in 6" :key="n" class="h-4 animate-pulse rounded bg-sunken" :style="{ width: `${96 - n * 8}%` }" />
          </div>
          <EmptyState v-else-if="locked" title="이 면접은 보고서를 만들지 않습니다" :hint="noEvaluation ? '실시간 녹음을 쓰지 않는 면접이라 대화 기록이 없습니다.' : '실시간 녹음을 쓰지 않는 면접이라 대화 기록이 없습니다. 오른쪽에서 평가를 적어 주세요.'">
            <template #icon><Lock :size="22" /></template>
          </EmptyState>
          <EmptyState v-else-if="!reportReady" title="아직 보고서가 없습니다" :hint="report?.status === 'FAILED' ? '보고서를 만들지 못했습니다. 다시 시도해 주세요.' : '면접이 끝나면 대화 내용으로 보고서를 만듭니다.'">
            <template #icon><FileText :size="22" /></template>
            <button v-if="interview.roomStatus === 'ENDED'" class="btn btn-primary" @click="regenerate"><Sparkles :size="16" />보고서 만들기</button>
          </EmptyState>
          <template v-else>
            <p v-if="waitingRefined" class="mb-4 flex items-center gap-2 border-l-2 border-warn py-0.5 pl-3.5 text-[0.9rem] font-medium text-warn">
              <RefreshCw :size="15" class="animate-spin" />실시간 전사로 만든 초안입니다. 녹취를 다시 정리한 보정본이 준비되면 자동으로 바뀝니다.
            </p>
            <ReportView :content="report.content" @jump="jump" />
            <p class="mt-5 border-t border-line pt-3 text-[0.8rem] text-faint">AI가 만든 참고 자료입니다. 합격 여부는 면접위원이 판단합니다. · {{ report.model }}</p>
          </template>
        </div>

        <!-- AI 참고 평가 -->
        <div v-if="showAi" v-show="tab === 'ai'" class="p-5">
          <p v-if="!aiReady" class="flex items-center gap-2 py-6 font-semibold text-sub"><RefreshCw v-if="aiPending" :size="16" class="animate-spin" />{{ aiPending ? 'AI 참고 평가를 만드는 중입니다…' : ai?.status === 'FAILED' ? 'AI 참고 평가를 만들지 못했습니다.' : interview.roomStatus === 'ENDED' ? 'AI 참고 평가가 없습니다.' : '면접이 끝나면 만들어집니다.' }}</p>
          <div v-else class="space-y-4">
            <p class="leading-relaxed text-sub">{{ ai.overallComment }}</p>
            <div v-for="s in ai.scores" :key="s.criterionCode" class="border-b border-line pb-4 last:border-0">
              <div class="flex items-center justify-between gap-3">
                <p class="font-semibold">{{ s.criterionName || criteria.find((c) => c.code === s.criterionCode)?.name || s.criterionCode }}</p>
                <div v-if="s.score" class="flex items-center gap-2">
                  <div class="flex gap-1"><span v-for="n in s.maxScore || 5" :key="n" class="h-1.5 w-6 rounded-sm" :class="n <= s.score ? 'bg-brand' : 'bg-sunken'" /></div>
                  <span class="w-9 text-right font-bold tabular-nums">{{ s.score }}<span class="text-[0.8rem] font-medium text-faint">/{{ s.maxScore || 5 }}</span></span>
                </div>
                <span v-else class="badge tone-neutral">근거 부족</span>
              </div>
              <p class="mt-1.5 leading-relaxed text-sub">{{ s.rationale }}</p>
              <button v-for="u in evidence(s.evidenceSeqs)" :key="u.seq" class="mt-2 block w-full rounded border-l-2 border-brand/40 bg-sunken/60 px-3 py-1.5 text-left text-[0.88rem] text-sub hover:bg-sunken" @click="jump(u.seq)">
                “{{ u.refinedText || u.rawText }}”
              </button>
            </div>
            <p class="text-[0.8rem] text-faint">참고용 점수입니다. 내 점수와 합산하지 않습니다.<template v-if="hrOnlyAi"> 면접위원에게는 보이지 않습니다.</template> · {{ ai.model }}</p>
          </div>
        </div>

        <!-- 대화 기록 -->
        <div v-show="tab === 'talk'" class="flex h-[62vh] flex-col">
          <TranscriptPane :utterances="utterances" :questions="questions" readonly />
        </div>

        <!-- 물은 질문: 잘 쓰인 질문을 은행에 담는다 -->
        <div v-show="tab === 'asked'" class="p-5">
          <AskedQuestionsPanel :questions="questions" />
        </div>
      </section>

      <aside v-if="noEvaluation && memo" class="card p-4 lg:sticky lg:top-0">
        <h2 class="h-sec">면접 중에 적은 메모</h2>
        <p class="mt-1 text-[0.8rem] text-faint">나만 볼 수 있습니다. 평가는 채용 시스템에 입력합니다.</p>
        <p class="mt-3 whitespace-pre-wrap leading-relaxed text-sub">{{ memo }}</p>
      </aside>
      <MyEvaluationPanel v-if="!noEvaluation" class="lg:sticky lg:top-0" :interview-id="id" :criteria="criteria" :ai-scores="has('aiEvaluation') && !hrOnlyAi ? ai?.scores || [] : []" :opinion-draft="opinionDraft" @submitted="load" />
    </div>
  </div>
  <div v-else class="space-y-3"><div v-for="n in 3" :key="n" class="h-24 animate-pulse rounded-lg bg-sunken" /></div>
</template>
