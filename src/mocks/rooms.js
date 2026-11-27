// 모의 방 배치(11/25 회의 반영, lib/features.js 의 feedback1125). 전부 가상의 값이다.
//
// 현업의 파일은 두 가지다: 지원자와 방(면접일자, 면접방 코드, 면접운영조, 임원순서, 직무순서), 방과 면접위원.
// 같은 방 코드(A1)를 임원(인성) 면접과 직무 면접이 함께 쓰므로, 화면에서는 면접 종류를 앞에 붙여 "임원 A1", "직무 A1"로 부른다.
//
// 주의: 이 파일의 주소와 값의 모양은 API 명세에 아직 없다. 화면을 먼저 보려고 가짜 데이터부터 맞춰 둔 것이고,
// 사내에서 만든 매칭 파일 처리(면접 운영조, 위원 조)의 이름이 정해지면 그쪽에 맞춘다.
//
// 모양
//   db.places   : 방 하나 = 그날 그 호실에서 열리는 한 종류의 면접 { id, date, type, roomName(호실), code(A1), interviewerIds }
//   면접.place  : { placeId, orderNo }  (없으면 방이 정해지지 않은 면접)
// 방의 면접위원이 기록의 주인이다: 방의 면접위원을 바꾸거나 지원자를 방에 넣으면 그 면접의 면접위원이 방의 면접위원으로 통째로 바뀐다.
// server.js 가 쓴다: assignRooms(db, cand), placeOf(db, it), roomRoutes({ db, cand, users, adminOnly })
import { ApiError } from '@/api/http.js'

export const PREFIX = { PERSONALITY: '임원', JOB: '직무' }
/** 면접 종류별로 쓸 수 있는 호실(표의 줄) */
const ROOM_NAMES = {
  PERSONALITY: ['301호', '302호', '303호'],
  JOB: ['401호', '402호', '403호', '404호', '405호', '406호'],
}
/** 그 시각의 날짜(이 PC의 시간대 기준) yyyy-mm-dd */
export const dayOf = (iso) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

let placeSeq = 7000

/**
 * 처음 한 번: 신입 면접에 방을 붙인다. 일정이 없는 면접은 방이 없다(매핑 안 됨).
 * 같은 날 같은 종류에서 면접위원 구성이 같은 면접끼리 한 방으로 묶고, 시각 순서로 순번을 매긴다.
 */
export function assignRooms(db, cand) {
  db.places = []
  const rows = db.interviews.filter((i) => cand(i.candidateId).track === 'NEW_GRAD' && i.scheduledAt && i.status !== 'CANCELED')
  const days = [...new Set(rows.map((i) => dayOf(i.scheduledAt)))].sort()
  const byKey = new Map() // '날짜|종류|면접위원 구성' → 방
  const countOf = new Map() // '날짜|종류' → 그날 그 종류의 방 수
  for (const it of [...rows].sort((a, b) => new Date(a.scheduledAt) - new Date(b.scheduledAt))) {
    const date = dayOf(it.scheduledAt)
    const dayType = `${date}|${it.type}`
    const key = `${dayType}|${[...it.interviewerIds].sort().join(',')}`
    if (!byKey.has(key)) {
      const n = (countOf.get(dayType) || 0) + 1
      countOf.set(dayType, n)
      // 방 코드: 하루에 글자 두 개(첫날 A·B, 둘째 날 C·D …). 방 번호가 홀수면 앞 글자, 짝수면 뒤 글자
      const letter = String.fromCharCode(65 + ((days.indexOf(date) * 2 + ((n - 1) % 2)) % 26))
      const place = { id: ++placeSeq, date, type: it.type, roomName: ROOM_NAMES[it.type][n - 1] || `${(it.type === 'JOB' ? 400 : 300) + n}호`, code: `${letter}${n}`, interviewerIds: [...it.interviewerIds], _n: 0 }
      byKey.set(key, place)
      db.places.push(place)
    }
    const place = byKey.get(key)
    place._n += 1
    it.place = { placeId: place.id, orderNo: place._n }
  }
}

/** 면접 응답에 싣는 방 정보. 방이 없으면 null */
export function placeOf(db, it) {
  const p = it.place && db.places?.find((x) => x.id === it.place.placeId)
  if (!p) return null
  return { placeId: p.id, date: p.date, roomCode: `${PREFIX[p.type]} ${p.code}`, roomName: p.roomName, orderNo: it.place.orderNo }
}

export function roomRoutes({ db, cand, users, adminOnly }) {
  const ofRecruitment = (id) => db.interviews.filter((i) => cand(i.candidateId).recruitmentId === Number(id) && cand(i.candidateId).track === 'NEW_GRAD' && i.status !== 'CANCELED')
  const place = (id) => {
    const p = db.places.find((x) => x.id === Number(id))
    if (!p) throw new ApiError(404, 'PLACE_NOT_FOUND', '방을 찾을 수 없습니다.')
    return p
  }
  const members = (p) => db.interviews.filter((i) => i.place?.placeId === p.id && i.status !== 'CANCELED').sort((a, b) => a.place.orderNo - b.place.orderNo)
  const renumber = (p) => members(p).forEach((it, i) => (it.place.orderNo = i + 1))
  const who = (it) => {
    const c = cand(it.candidateId)
    return { interviewId: it.id, type: it.type, status: it.status, scheduledAt: it.scheduledAt, candidate: { id: c.id, name: c.name, applicantNo: c.applicantNo, jobTitle: c.jobTitle } }
  }
  const userRef = (uid) => (({ id, name, department }) => ({ id, name, department }))(users.find((u) => u.id === uid))
  const view = (p) => ({
    id: p.id, date: p.date, type: p.type, roomName: p.roomName, code: p.code, roomCode: `${PREFIX[p.type]} ${p.code}`,
    interviewers: p.interviewerIds.map(userRef),
    candidates: members(p).map((it) => ({ ...who(it), orderNo: it.place.orderNo })),
  })
  /** 같은 날 같은 종류에서 호실과 방 코드는 하나씩만 */
  function checkFree(p, { roomName = p.roomName, code = p.code }) {
    const others = db.places.filter((x) => x.id !== p.id && x.date === p.date && x.type === p.type)
    if (others.some((x) => x.roomName === roomName)) throw new ApiError(409, 'PLACE_TAKEN', `그날 ${roomName}에는 이미 다른 방이 있습니다.`)
    if (others.some((x) => x.code === code)) throw new ApiError(409, 'PLACE_CODE_TAKEN', `그날 ${PREFIX[p.type]} ${code} 방이 이미 있습니다.`)
  }

  return [
    // 방 배치 전체. items 는 방 하나가 한 줄이고 면접위원과 지원자(순번 순서)가 들어 있다.
    // roomNames 는 표의 줄(면접 종류별 호실), unassigned 는 방이 정해지지 않은 면접, interviewerPool 은 고를 수 있는 면접위원이다.
    ['GET', '/recruitments/:id/rooms', ([id]) => {
      const rows = ofRecruitment(id)
      const mine = new Set(rows.map((i) => i.id))
      const items = db.places.filter((p) => members(p).some((i) => mine.has(i.id)) || !members(p).length).map(view)
        .sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type) || a.roomName.localeCompare(b.roomName))
      return {
        dates: [...new Set(items.map((r) => r.date))].sort(),
        roomNames: Object.fromEntries(Object.keys(ROOM_NAMES).map((t) => [t, [...new Set([...ROOM_NAMES[t], ...items.filter((r) => r.type === t).map((r) => r.roomName)])].sort()])),
        items,
        unassigned: rows.filter((i) => !i.place).map(who),
        interviewerPool: users.map((u) => userRef(u.id)),
      }
    }],
    // 빈 칸에 방 만들기: { date, type, roomName, code }
    ['POST', '/recruitments/:id/rooms', (_, { body }) => {
      adminOnly()
      const code = String(body.code || '').trim().toUpperCase()
      if (!code) throw new ApiError(400, 'VALIDATION', '방 코드를 적어 주세요.')
      const p = { id: ++placeSeq, date: body.date, type: body.type, roomName: body.roomName, code, interviewerIds: [] }
      checkFree(p, {})
      db.places.push(p)
      return view(p)
    }],
    // 방 고치기: 보낸 것만 바꾼다 { code, roomName, interviewerIds, order: [면접 id …] }
    ['PATCH', '/recruitments/:id/rooms/:placeId', ([, placeId], { body }) => {
      adminOnly()
      const p = place(placeId)
      if (body.code !== undefined || body.roomName !== undefined) {
        const next = { roomName: body.roomName ?? p.roomName, code: body.code !== undefined ? String(body.code).trim().toUpperCase() : p.code }
        if (!next.code) throw new ApiError(400, 'VALIDATION', '방 코드를 적어 주세요.')
        checkFree(p, next)
        Object.assign(p, next)
      }
      if (body.interviewerIds) {
        p.interviewerIds = [...new Set(body.interviewerIds.map(Number))]
        members(p).forEach((it) => (it.interviewerIds = [...p.interviewerIds]))
      }
      if (body.order) {
        const list = members(p)
        body.order.forEach((interviewId, i) => {
          const it = list.find((x) => x.id === Number(interviewId))
          if (it) it.place.orderNo = i + 1
        })
        renumber(p)
      }
      return view(p)
    }],
    // 방 지우기: 지원자가 없는 방만
    ['DELETE', '/recruitments/:id/rooms/:placeId', ([, placeId]) => {
      adminOnly()
      const p = place(placeId)
      if (members(p).length) throw new ApiError(409, 'PLACE_NOT_EMPTY', '지원자가 있는 방은 지울 수 없습니다. 지원자를 먼저 옮겨 주세요.')
      db.places = db.places.filter((x) => x.id !== p.id)
      return null
    }],
    // 면접을 방에 넣거나(맨 뒤 순번) 옮기거나 뺀다: { placeId } (null 이면 방에서 뺀다)
    ['PUT', '/interviews/:id/place', ([id], { body }) => {
      adminOnly()
      const it = db.interviews.find((i) => i.id === Number(id))
      if (!it) throw new ApiError(404, 'INTERVIEW_NOT_FOUND', '면접을 찾을 수 없습니다.')
      const from = it.place && db.places.find((x) => x.id === it.place.placeId)
      if (body.placeId == null) {
        delete it.place
      } else {
        const to = place(body.placeId)
        if (to.type !== it.type) throw new ApiError(400, 'PLACE_TYPE_MISMATCH', `${PREFIX[it.type]} 면접은 ${PREFIX[it.type]} 방에만 넣을 수 있습니다.`)
        it.place = { placeId: to.id, orderNo: members(to).length + 1 }
        it.interviewerIds = [...to.interviewerIds]
      }
      if (from) renumber(from)
      return { place: placeOf(db, it) }
    }],
  ]
}
