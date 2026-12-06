import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import dayjs from 'dayjs'
import { ArrowDown, ArrowUp, Check, Minus, X } from 'lucide-react'
import type { ApiSchemas } from '@sadhana/api-contract'
import { cn } from '@/shared/lib/utils'
import { useSession } from '@/shared/model/session'
import { Button } from '@/shared/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/shared/components/ui/toggle-group'
import { useStatistics } from '@/features/statistics/model/use-statistics'
import {
  formatMinutes,
  movePeriod,
  periodDistance,
  periodLabel,
  periodStart,
  scales,
  type Granularity,
} from '@/features/statistics/model/calendar'

const rows = [
  ['wakeTime', 'Подъём'],
  ['nap', 'Дневной сон'],
  ['duration', 'Сон (итого)'],
  ['bedtime', 'Отбой'],
] as const
type SleepMetricKey = (typeof rows)[number][0]

const periodColumnWidthRem = 3.25
const rowHeaderWidthRem = 5.5

const dailyHabitMarkers = {
  done: { Icon: Check, label: 'Выполнено', colors: 'border-green-200 bg-green-100' },
  failed: { Icon: X, label: 'Не выполнено', colors: 'border-red-200 bg-red-100' },
  unmarked: { Icon: Minus, label: 'Не отмечено', colors: 'border-gray-200 bg-gray-100' },
}

const shortMonths = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

function StatisticsTable({ userId, asOfDate }: { userId: string; asOfDate: string }) {
  const habitId = new URLSearchParams(window.location.search).get('habitId') ?? undefined
  const [includeArchived, setIncludeArchived] = useState(false)
  const [granularity, setGranularity] = useState<Granularity>('week')
  const [anchor, setAnchor] = useState(asOfDate)
  const [loadAnchor, setLoadAnchor] = useState(asOfDate)
  const [viewport, setViewport] = useState({ left: 0, width: 600, rem: 16 })
  const scroll = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; left: number } | null>(null)
  const pendingPosition = useRef(true)
  const { ranges, queries, firstPeriod, count, historyFrom } = useStatistics(
    userId,
    granularity,
    asOfDate,
    loadAnchor,
    includeArchived,
    habitId
  )
  const columnWidth = periodColumnWidthRem * viewport.rem
  const labelWidth = rowHeaderWidthRem * viewport.rem
  const visibleWidth = Math.max(columnWidth, viewport.width - labelWidth)
  const firstVisible = Math.max(0, Math.floor(viewport.left / columnWidth))
  const lastVisible = Math.min(
    count - 1,
    Math.ceil((viewport.left + visibleWidth) / columnWidth) - 1
  )
  const currentPeriodVisible = lastVisible === count - 1
  const start = Math.max(0, firstVisible - 3)
  const stop = Math.min(count, lastVisible + 4)
  const indices = Array.from(
    { length: Math.max(0, stop - start) },
    (_, index) => index + start
  )
  const columns = new Map(
    queries
      .flatMap((query) => query.data?.columns ?? [])
      .map((column) => [column.from, column])
  )
  const tableFillsViewport = labelWidth + count * columnWidth >= viewport.width
  const visibleColumns = indices.flatMap((index) => {
    const date = movePeriod(firstPeriod, index, granularity)
    const column = columns.get(date)
    if (!column) return []
    return [
      {
        index,
        column,
        previous: index > 0 ? columns.get(movePeriod(date, -1, granularity)) : undefined,
        className: cn(
          'absolute top-0 flex h-full items-center justify-center',
          (index < count - 1 || !tableFillsViewport) && 'border-r'
        ),
        style: {
          left: `${rowHeaderWidthRem + index * periodColumnWidthRem}rem`,
          width: `${periodColumnWidthRem}rem`,
        },
      },
    ]
  })
  const habits = queries.filter(query => query.data).sort((a, b) => b.dataUpdatedAt - a.dataUpdatedAt)[0]?.data?.habits ?? []
  const tableRows = [
    ...rows.map(([key, label]) => ({ key, label, habit: false as const })),
    ...habits.map(habit => ({ key: habit.key, label: habit.label, habit: true as const })),
  ]
  const loadedRanges = queries.flatMap((query, index) =>
    query.data ? [ranges[index]] : []
  )

  const updateViewport = () => {
    const element = scroll.current
    if (!element) return
    const rem =
      Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    setViewport({ left: element.scrollLeft, width: element.clientWidth || 600, rem })
  }
  useLayoutEffect(() => {
    const element = scroll.current
    if (!element) return
    updateViewport()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(updateViewport)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const previousScale = useRef<{
    key: string
    first: string
    granularity: Granularity
    width: number
  } | null>(null)
  useLayoutEffect(() => {
    const element = scroll.current
    if (!element) return
    // The scale can change the region width before ResizeObserver reports it.
    const width = element.clientWidth || viewport.width
    const rem =
      Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    const measuredColumnWidth = periodColumnWidthRem * rem
    const measuredVisibleWidth = Math.max(measuredColumnWidth, width - rowHeaderWidthRem * rem)
    const scale = `${granularity}:${firstPeriod}:${count}:${width}`
    if (previousScale.current?.key !== scale || pendingPosition.current) {
      const index = Math.max(
        0,
        Math.min(
          count - 1,
          periodDistance(firstPeriod, periodStart(anchor, granularity), granularity)
        )
      )
      if (
        previousScale.current?.granularity === granularity &&
        previousScale.current.width === width &&
        !pendingPosition.current
      ) {
        element.scrollLeft +=
          periodDistance(firstPeriod, previousScale.current.first, granularity) *
          measuredColumnWidth
      } else {
        element.scrollLeft = Math.max(
          0,
          (index + 1) * measuredColumnWidth - measuredVisibleWidth
        )
      }
      previousScale.current = { key: scale, first: firstPeriod, granularity, width }
      pendingPosition.current = false
      updateViewport()
      const first = Math.floor(element.scrollLeft / measuredColumnWidth)
      const last = Math.min(
        count - 1,
        Math.ceil((element.scrollLeft + measuredVisibleWidth) / measuredColumnWidth) - 1
      )
      setLoadAnchor(movePeriod(firstPeriod, Math.floor((first + last) / 2), granularity))
    }
  }, [granularity, firstPeriod, count, anchor, columnWidth, visibleWidth, viewport.width])

  const onScroll = () => {
    const element = scroll.current!
    let left = element.scrollLeft
    if (loadedRanges.length) {
      const lower = loadedRanges.map((range) => range.from).sort()[0]
      const upper = loadedRanges
        .map((range) => range.toExclusive)
        .sort()
        .at(-1)!
      // A large placeholder is reachable on each side; movement beyond it waits for data.
      const min = Math.max(
        0,
        periodDistance(firstPeriod, lower, granularity) * columnWidth - visibleWidth
      )
      const max = Math.min(
        Math.max(0, count * columnWidth - visibleWidth),
        periodDistance(firstPeriod, upper, granularity) * columnWidth
      )
      left = Math.max(min, Math.min(max, left))
      element.scrollLeft = left
    }
    const first = Math.floor(left / columnWidth)
    const last = Math.min(count - 1, Math.ceil((left + visibleWidth) / columnWidth) - 1)
    setLoadAnchor(movePeriod(firstPeriod, Math.floor((first + last) / 2), granularity))
    const anchorIndex = periodDistance(
      firstPeriod,
      periodStart(anchor, granularity),
      granularity
    )
    if (anchorIndex < first || anchorIndex > last)
      setAnchor(movePeriod(firstPeriod, last, granularity))
    updateViewport()
  }

  const missing = indices.filter(
    (index) => !columns.has(movePeriod(firstPeriod, index, granularity))
  )
  const missingGroups: number[][] = []
  for (const index of missing) {
    const last = missingGroups.at(-1)
    if (last?.at(-1) === index - 1) last.push(index)
    else missingGroups.push([index])
  }

  return (
    <main className="min-w-0 grow p-3">
      <div className="mx-auto max-w-5xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            className="flex-wrap"
            value={granularity}
            aria-label="Масштаб статистики"
            onValueChange={(value) => {
              if (!value || value === granularity) return
              pendingPosition.current = true
              setAnchor(asOfDate)
              setLoadAnchor(asOfDate)
              setGranularity(value as Granularity)
            }}
          >
            {scales.map(([value, label]) => (
              <ToggleGroupItem
                key={value}
                value={value}
                aria-pressed={granularity === value}
                className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <div className="flex w-full items-center gap-3 md:w-auto">
            {!habitId && <label className="order-1 flex items-center gap-2 text-sm md:order-2">
              <input type="checkbox" checked={includeArchived} onChange={event => setIncludeArchived(event.target.checked)} />
              Архивные
            </label>}
            {habitId && <a href="/" className="order-1 text-sm underline md:order-2">К привычкам</a>}
            <Button
              size="sm"
              variant="ghost"
              disabled={currentPeriodVisible}
              className={currentPeriodVisible ? 'invisible order-2 md:order-1' : 'order-2 md:order-1'}
              onClick={() => {
                pendingPosition.current = true
                setAnchor(asOfDate)
                setLoadAnchor(asOfDate)
                if (scroll.current) {
                  scroll.current.scrollLeft = count * columnWidth
                  updateViewport()
                }
              }}
            >
              Сегодня
            </Button>
          </div>
        </div>
        <div
          ref={scroll}
          role="region"
          aria-label="История сна и привычек"
          tabIndex={0}
          className={`relative overflow-x-auto overscroll-x-contain rounded border focus-visible:outline-2 ${granularity === 'year' ? 'max-w-118' : 'max-w-full'}`}
          onScroll={onScroll}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault()
              scroll.current!.scrollLeft +=
                event.key === 'ArrowLeft' ? -columnWidth : columnWidth
              onScroll()
            }
          }}
          onPointerDown={(event) => {
            if (
              event.pointerType === 'mouse' &&
              event.button === 0 &&
              !(event.target as HTMLElement).closest('button')
            ) {
              drag.current = { x: event.clientX, left: event.currentTarget.scrollLeft }
              event.currentTarget.setPointerCapture(event.pointerId)
            }
          }}
          onPointerMove={(event) => {
            if (drag.current) {
              event.currentTarget.scrollLeft =
                drag.current.left + drag.current.x - event.clientX
              onScroll()
            }
          }}
          onPointerUp={() => {
            drag.current = null
          }}
          onPointerCancel={() => {
            drag.current = null
          }}
        >
          <div
            role="table"
            aria-label="Статистика сна и привычек"
            aria-colcount={count + 1}
            className="relative text-xs select-none"
            style={{ width: `${rowHeaderWidthRem + count * periodColumnWidthRem}rem`, minWidth: '100%' }}
          >
            <div role="row" className="relative h-12 border-b bg-gray-100">
              <div
                role="columnheader"
                className="sticky left-0 z-20 h-full w-22 border-r bg-gray-100"
              />
              {visibleColumns.map(({ index, column: { from: date }, className, style }) => (
                <div
                  role="columnheader"
                  aria-colindex={index + 2}
                  key={date}
                  className={className}
                  style={style}
                >
                  <button
                    className="h-full w-full tabular-nums"
                    aria-label={date}
                    onClick={() => setAnchor([date, asOfDate].sort()[0])}
                  >
                    <PeriodHeading date={date} granularity={granularity} />
                  </button>
                </div>
              ))}
            </div>
            {tableRows.map(({ key, label, habit }, rowIndex) => (
              <Fragment key={key}>
                {rowIndex === 4 && (
                  <div aria-hidden="true" className="h-2 border-b bg-gray-100" />
                )}
                <div
                  role="row"
                  className={cn('relative h-10', rowIndex < tableRows.length - 1 && 'border-b')}
                >
                  <div
                    role="rowheader"
                    className="sticky left-0 z-20 flex h-full w-22 items-center border-r bg-background px-1"
                  >
                    {label}
                  </div>
                  {visibleColumns.map(({ index, column, previous, className, style }) => (
                    <div
                      role="cell"
                      aria-colindex={index + 2}
                      key={column.from}
                      className={className}
                      style={style}
                    >
                      {habit ? (
                        <HabitValue
                          value={column.habits.find(value => value.habitId === key)}
                          previousRate={previous?.habits.find(value => value.habitId === key)?.successRate}
                          daily={granularity === 'day'}
                        />
                      ) : (
                        <SleepValue metric={key} value={column[key]} previous={previous?.[key].value} />
                      )}
                    </div>
                  ))}
                </div>
              </Fragment>
            ))}
            {missingGroups.map((group) => {
              const from = movePeriod(firstPeriod, group[0], granularity)
              const to = movePeriod(firstPeriod, group.at(-1)! + 1, granularity)
              const affected = queries.filter(
                (_, index) => ranges[index].from < to && ranges[index].toExclusive > from
              )
              const failed = affected.some((query) => query.isError)
              return (
                <div
                  key={from}
                  role={failed ? 'alert' : 'status'}
                  className="absolute inset-y-0 flex flex-col items-center justify-center gap-2 bg-muted/70 p-2 text-center"
                  style={{
                    left: `${rowHeaderWidthRem + group[0] * periodColumnWidthRem}rem`,
                    width: `${group.length * periodColumnWidthRem}rem`,
                  }}
                >
                  {failed ? (
                    <>
                      <span>Не удалось загрузить историю</span>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => affected.forEach((query) => void query.refetch())}
                      >
                        Повторить
                      </Button>
                    </>
                  ) : (
                    'Загрузка…'
                  )}
                </div>
              )
            })}
          </div>
        </div>
        {!historyFrom && !queries.some((query) => query.isError) && (
          <p role="status">Загрузка статистики…</p>
        )}
      </div>
    </main>
  )
}

function PeriodHeading({ date, granularity }: { date: string; granularity: Granularity }) {
  if (granularity === 'year') return periodLabel(date, granularity)

  const start = dayjs(date)
  const month = shortMonths[start.month()]
  const weekEnd = start.add(6, 'day')
  const primary = granularity === 'week'
    ? `${start.format('D')}–${weekEnd.format('D')}`
    : granularity === 'month' ? month : `${start.format('D')} ${month}`
  const secondary = granularity === 'week'
    ? `${month} ${start.format('YY')}`
    : start.format('YYYY')

  return (
    <>
      <span className="block font-medium">{primary}</span>
      {' '}
      <span className="block text-muted-foreground">{secondary}</span>
    </>
  )
}

function TrendValue({
  label,
  change,
  lowerIsBetter = false,
}: {
  label: string
  change: number
  lowerIsBetter?: boolean
}) {
  if (change === 0) return label

  const increased = change > 0
  const improved = increased !== lowerIsBetter
  const Arrow = increased ? ArrowUp : ArrowDown
  return (
    <span className="inline-flex items-center gap-0.5 whitespace-nowrap">
      <span>{label}</span>
      <Arrow
        role="img"
        aria-label={`${increased ? 'Увеличение' : 'Уменьшение'}, ${improved ? 'улучшение' : 'ухудшение'}`}
        viewBox="4 0 16 24"
        className={cn('h-3 w-2 shrink-0', improved ? 'text-green-600' : 'text-red-600')}
      />
    </span>
  )
}

function SleepValue({
  metric,
  value,
  previous,
}: {
  metric: SleepMetricKey
  value: ApiSchemas['SleepMetric']
  previous?: number | null
}) {
  if (metric === 'nap') return formatMinutes(value.sum === 0 ? null : value.value)

  const clock = metric === 'bedtime' || metric === 'wakeTime'
  const label = formatMinutes(value.value, clock)
  if (value.value === null || previous == null) return label

  let change = value.value - previous
  // Compare clock times by the shortest change across midnight, as in the old statistics.
  if (clock && change >= 720) change -= 1440
  if (clock && change < -720) change += 1440
  return <TrendValue label={label} change={change} lowerIsBetter={clock} />
}

function HabitValue({
  value,
  previousRate,
  daily,
}: {
  value?: ApiSchemas['HabitStatisticsValue']
  previousRate?: number | null
  daily: boolean
}) {
  if (!daily) {
    if (value?.successRate == null) return '—'
    const percent = Math.round(value.successRate * 100)
    const change = previousRate == null ? 0 : percent - Math.round(previousRate * 100)
    return <TrendValue label={`${percent}%`} change={change} />
  }
  const state = value?.state ?? 'unmarked'
  if (state === 'notApplicable') return 'н/а'

  const { Icon, label, colors } = dailyHabitMarkers[state]
  return (
    <span
      role="img"
      aria-label={label}
      className={cn('inline-flex size-6 items-center justify-center rounded border text-gray-700', colors)}
    >
      <Icon aria-hidden="true" className="size-3.5" strokeWidth={2.5} />
    </span>
  )
}

function StatisticsPage() {
  const { session } = useSession()
  const [today, setToday] = useState(() => dayjs().format('YYYY-MM-DD'))
  useEffect(() => {
    const update = () => setToday(dayjs().format('YYYY-MM-DD'))
    const timer = window.setInterval(update, 30_000)
    window.addEventListener('focus', update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', update)
    }
  }, [])
  return (
    <StatisticsTable
      key={`${session?.userId}:${today}`}
      userId={session?.userId ?? ''}
      asOfDate={today}
    />
  )
}

export const Component = StatisticsPage
