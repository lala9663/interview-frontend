import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router'
import { useAuth } from '@/stores/auth.js'
import { has } from '@/lib/features.js'

// 화면을 더할 때: features/<기능>/<Page>.vue를 만들고 여기에 한 줄, components/AppShell.vue의 allNav에 한 줄.
const routes = [
  { path: '/login', name: 'login', component: () => import('@/features/auth/LoginPage.vue'), meta: { public: true, bare: true } },
  { path: '/', name: 'today', component: () => import('@/features/today/TodayPage.vue') },
  { path: '/candidates', name: 'candidates', component: () => import('@/features/candidates/CandidatesPage.vue') },
  { path: '/candidates/:id', name: 'candidate', component: () => import('@/features/candidates/CandidateDetailPage.vue'), props: true },
  { path: '/interviews/:id', name: 'prep', component: () => import('@/features/interview/PrepPage.vue'), props: true },
  { path: '/interviews/:id/room', name: 'room', component: () => import('@/features/room/RoomPage.vue'), props: true, meta: { bare: true } },
  { path: '/interviews/:id/review', name: 'review', component: () => import('@/features/review/ReviewPage.vue'), props: true },
  { path: '/pipeline', name: 'pipeline', component: () => import('@/features/pipeline/PipelinePage.vue'), meta: { feature: 'pipeline' } },
  // 방 배치(신입 공채, 11/25 회의 반영). 5주 차 목업부터
  { path: '/room-plan', name: 'room-plan', component: () => import('@/features/rooms/RoomPlanPage.vue'), meta: { feature: 'feedback1125' } },
  // 관리(관리자 전용). 하위 탭은 features/admin/AdminTabs.vue의 표와 맞춘다.
  { path: '/admin', name: 'admin', component: () => import('@/features/admin/OperationsPage.vue'), meta: { admin: true, feature: 'operations' } },
  { path: '/admin/setup', name: 'admin-setup', component: () => import('@/features/admin/SetupPage.vue'), meta: { admin: true } },
  { path: '/admin/quality', name: 'admin-quality', component: () => import('@/features/admin/QualityPage.vue'), meta: { admin: true, feature: 'quality' } },
  { path: '/admin/interviewers', name: 'admin-interviewers', component: () => import('@/features/admin/InterviewersPage.vue'), meta: { admin: true, feature: 'interviewerStats' } },
  { path: '/admin/calendar', name: 'admin-calendar', component: () => import('@/features/admin/CalendarPage.vue'), meta: { admin: true, feature: 'calendar' } },
  { path: '/admin/personas', name: 'admin-personas', component: () => import('@/features/admin/PersonaPage.vue'), meta: { admin: true, feature: 'persona' } },
  { path: '/admin/models', name: 'admin-models', component: () => import('@/features/admin/ModelPage.vue'), meta: { admin: true, feature: 'modelSwitch' } },
  { path: '/admin/system', name: 'admin-system', component: () => import('@/features/admin/SystemStatusPage.vue'), meta: { admin: true, feature: 'systemStatus' } },
  { path: '/question-bank', name: 'bank', component: () => import('@/features/bank/QuestionBankPage.vue'), meta: { feature: 'questionBank' } },
  { path: '/:rest(.*)*', redirect: '/' },
]

// 파일로 여는 시연용 빌드(VITE_ROUTER=hash)는 서버가 없으므로 주소의 # 뒤로 화면을 구분한다
const history = import.meta.env.VITE_ROUTER === 'hash' ? createWebHashHistory() : createWebHistory()

export const router = createRouter({ history, routes })

router.beforeEach((to) => {
  const auth = useAuth()
  if (!to.meta.public && !auth.isLoggedIn) return { name: 'login', query: to.fullPath !== '/' ? { next: to.fullPath } : {} }
  if (to.name === 'login' && auth.isLoggedIn) return { name: 'today' }
  // 관리자 전용 화면. 실제 권한 검사는 백엔드가 한다.
  if (to.meta.admin && !auth.isAdmin) return { name: 'today' }
  // 주차별 목업에서 아직 보여 주지 않는 화면(lib/features.js). 그 밖의 빌드에서는 항상 통과한다.
  if (to.meta.feature && !has(to.meta.feature)) return { name: to.meta.admin ? 'admin-setup' : 'today' }
  return true
})
