import { useMemo } from 'react'
import { useGameStore } from '@/store/gameStore'
import { Skull, Target, Heart, Zap, FlaskConical, AlertTriangle, TrendingUp } from 'lucide-react'
import type { Player } from '@/types/game'

export interface ThreatScoreResult {
  playerId: string
  score: number
  level: 'critical' | 'high' | 'medium' | 'low'
}

export interface PoisonStackLike {
  poisonType: string
  doses: number
  injectedAt: number
  triggerTurn: number
  source: string
}

function mergePoisonStacks(
  player: Player,
  poisonRecords: ReturnType<typeof useGameStore.getState>['poisonRecords']
): PoisonStackLike[] {
  const merged: PoisonStackLike[] = [...player.poisonStacks]
  const seenKeys = new Set(player.poisonStacks.map((s) => `${s.poisonType}|${s.source}|${s.triggerTurn}|${s.doses}`))

  for (const rec of poisonRecords) {
    if (rec.isSettled) continue
    if (rec.targetId !== player.id) continue
    const key = `${rec.poisonType}|${rec.attackerName}|${rec.triggerTurn}|${rec.doses}`
    if (!seenKeys.has(key)) {
      merged.push({
        poisonType: rec.poisonType,
        doses: rec.doses,
        injectedAt: rec.injectedAt,
        triggerTurn: rec.triggerTurn,
        source: rec.attackerName,
      })
      seenKeys.add(key)
    }
  }
  return merged
}

export function calculateThreatScore(player: Player, context: {
  totalPoisonAttacks: number
  targetCounts: Map<string, number>
  currentTurn: number
  poisonDefs: ReturnType<typeof useGameStore.getState>['poisonDefinitions']
  poisonRecords: ReturnType<typeof useGameStore.getState>['poisonRecords']
}): ThreatScoreResult {
  if (!player.isAlive) {
    return { playerId: player.id, score: 0, level: 'low' }
  }

  let score = 0

  const hpRatio = player.hp / player.maxHp
  if (hpRatio > 0.8) score += 25
  else if (hpRatio > 0.5) score += 18
  else if (hpRatio > 0.3) score += 10
  else score += 3

  const apRatio = player.actionPoints / player.maxActionPoints
  score += Math.round(apRatio * 20)

  score += Math.min(player.agility * 2, 15)

  const allStacks = mergePoisonStacks(player, context.poisonRecords)
  const pendingDamage = allStacks.reduce((acc, stack) => {
    const def = context.poisonDefs.find((d) => d.id === stack.poisonType)
    return acc + (def ? def.damagePerDose * stack.doses : 0)
  }, 0)
  if (pendingDamage === 0) score += 10
  else if (pendingDamage < player.hp * 0.3) score += 5
  else if (pendingDamage < player.hp) score += 0
  else score -= 10

  score += Math.min(player.statusEffects.length === 0 ? 10 : 0, 10)

  score = Math.max(0, Math.min(100, score))

  let level: ThreatScoreResult['level'] = 'low'
  if (score >= 75) level = 'critical'
  else if (score >= 55) level = 'high'
  else if (score >= 35) level = 'medium'

  return { playerId: player.id, score, level }
}

export function isDyingPlayer(
  player: Player,
  poisonDefs: ReturnType<typeof useGameStore.getState>['poisonDefinitions'],
  currentTurn: number,
  poisonRecords?: ReturnType<typeof useGameStore.getState>['poisonRecords']
): boolean {
  if (!player.isAlive) return false

  const hpRatio = player.hp / player.maxHp
  if (hpRatio <= 0.25) return true

  const allStacks = poisonRecords ? mergePoisonStacks(player, poisonRecords) : player.poisonStacks
  const imminentDamage = allStacks.reduce((acc, stack) => {
    if (stack.triggerTurn > currentTurn + 1) return acc
    const def = poisonDefs.find((d) => d.id === stack.poisonType)
    if (!def) return acc
    if (!def.isLethal && stack.triggerTurn > currentTurn) return acc
    return acc + def.damagePerDose * stack.doses
  }, 0)

  if (imminentDamage >= player.hp) return true

  return false
}

export function getTotalPendingPoisonDamage(
  player: Player,
  poisonDefs: ReturnType<typeof useGameStore.getState>['poisonDefinitions'],
  poisonRecords: ReturnType<typeof useGameStore.getState>['poisonRecords']
): number {
  return mergePoisonStacks(player, poisonRecords).reduce((acc, s) => {
    const def = poisonDefs.find((d) => d.id === s.poisonType)
    return acc + (def ? def.damagePerDose * s.doses : 0)
  }, 0)
}

export default function TrialStats() {
  const players = useGameStore((s) => s.players)
  const commands = useGameStore((s) => s.commands)
  const poisonRecords = useGameStore((s) => s.poisonRecords)
  const currentTurn = useGameStore((s) => s.currentTurn)
  const currentPhase = useGameStore((s) => s.currentPhase)
  const poisonDefs = useGameStore((s) => s.poisonDefinitions)
  const snapshots = useGameStore((s) => s.snapshots)

  const stats = useMemo(() => {
    const totalPlayers = players.length
    const alivePlayers = players.filter((p) => p.isAlive)
    const aliveCount = alivePlayers.length
    const survivalRate = totalPlayers > 0 ? (aliveCount / totalPlayers) * 100 : 0

    const totalPoisonCount = poisonRecords.length

    const unsettledPoisonCount = poisonRecords.filter((r) => !r.isSettled).length

    const phaseIsComplete = currentPhase === 'complete'

    const consumedApFromSnapshots = snapshots.reduce(
      (acc, snap) => acc + snap.commands.reduce((a, c) => a + c.cost, 0),
      0
    )
    const consumedApFromCurrent = phaseIsComplete ? 0 : commands.reduce((acc, c) => acc + c.cost, 0)
    const consumedApFromCommands = consumedApFromSnapshots + consumedApFromCurrent

    const totalTurnsElapsed = snapshots.length
    const aliveMaxApTotal = alivePlayers.reduce((acc, p) => acc + p.maxActionPoints, 0)
    const totalApAvailable = aliveMaxApTotal * Math.max(totalTurnsElapsed, 0)
    const currentRemainingAp = alivePlayers.reduce((acc, p) => acc + p.actionPoints, 0)
    let totalConsumedAp = consumedApFromCommands
    if (totalTurnsElapsed > 0) {
      totalConsumedAp = Math.max(totalConsumedAp, totalApAvailable - currentRemainingAp)
    }

    const targetCounts = new Map<string, number>()
    for (const snap of snapshots) {
      for (const cmd of snap.commands) {
        if (cmd.target && cmd.targetName) {
          targetCounts.set(cmd.targetName, (targetCounts.get(cmd.targetName) ?? 0) + 1)
        }
      }
    }
    if (!phaseIsComplete) {
      for (const cmd of commands) {
        if (cmd.target && cmd.targetName) {
          targetCounts.set(cmd.targetName, (targetCounts.get(cmd.targetName) ?? 0) + 1)
        }
      }
    }

    let mostTargeted: { name: string; count: number } | null = null
    for (const [name, count] of targetCounts.entries()) {
      if (!mostTargeted || count > mostTargeted.count) {
        mostTargeted = { name, count }
      }
    }

    const dyingPlayers = alivePlayers.filter((p) => isDyingPlayer(p, poisonDefs, currentTurn, poisonRecords))

    const threatScores = players.map((p) =>
      calculateThreatScore(p, {
        totalPoisonAttacks: totalPoisonCount,
        targetCounts,
        currentTurn,
        poisonDefs,
        poisonRecords,
      })
    )

    return {
      totalPlayers,
      aliveCount,
      survivalRate,
      totalPoisonCount,
      unsettledPoisonCount,
      totalConsumedAp,
      totalApAvailable,
      mostTargeted,
      dyingPlayers,
      threatScores,
      targetCounts,
    }
  }, [players, commands, poisonRecords, currentTurn, currentPhase, poisonDefs, snapshots])

  const StatItem = ({
    icon,
    label,
    value,
    subValue,
    valueClass,
  }: {
    icon: React.ReactNode
    label: string
    value: string
    subValue?: string
    valueClass?: string
  }) => (
    <div className="flex items-start gap-2.5">
      <div className="mt-0.5 text-gold-400 shrink-0">{icon}</div>
      <div className="min-w-0">
        <div className="text-bone-400 text-[11px] leading-tight mb-0.5">{label}</div>
        <div className={`font-serif font-bold text-base tabular-nums leading-tight ${valueClass ?? 'text-bone-100'}`}>
          {value}
        </div>
        {subValue && <div className="text-[10px] text-bone-500 mt-0.5">{subValue}</div>}
      </div>
    </div>
  )

  const getThreatColor = (level: ThreatScoreResult['level']) => {
    switch (level) {
      case 'critical':
        return { text: 'text-blood-300', bg: 'bg-blood-900/40', border: 'border-blood-500/40' }
      case 'high':
        return { text: 'text-orange-400', bg: 'bg-orange-900/30', border: 'border-orange-500/40' }
      case 'medium':
        return { text: 'text-gold-400', bg: 'bg-gold-900/30', border: 'border-gold-500/40' }
      default:
        return { text: 'text-emerald-400', bg: 'bg-emerald-900/30', border: 'border-emerald-500/40' }
    }
  }

  const getThreatLabel = (level: ThreatScoreResult['level']) => {
    switch (level) {
      case 'critical':
        return '极度危险'
      case 'high':
        return '高危'
      case 'medium':
        return '中等'
      default:
        return '低危'
    }
  }

  return (
    <div className="card-abyss border-gold-glow rounded-lg p-4 mb-4">
      <div className="flex items-center justify-between mb-3 border-b border-gold-500/10 pb-2">
        <h2 className="font-serif text-lg font-bold text-gold-400 text-glow-gold flex items-center gap-2">
          <TrendingUp className="w-4 h-4" />
          审判统计
        </h2>
        <span className="text-bone-500 text-[10px]">实时统计 · 每回合更新</span>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
        <StatItem
          icon={<Heart className="w-4 h-4" />}
          label="存活率"
          value={`${stats.survivalRate.toFixed(0)}%`}
          subValue={`${stats.aliveCount}/${stats.totalPlayers} 存活`}
          valueClass={
            stats.survivalRate >= 75
              ? 'text-emerald-400'
              : stats.survivalRate >= 50
              ? 'text-gold-400'
              : stats.survivalRate >= 25
              ? 'text-orange-400'
              : 'text-blood-300'
          }
        />

        <StatItem
          icon={<Skull className="w-4 h-4" />}
          label="总投毒次数"
          value={stats.totalPoisonCount.toString()}
          subValue={stats.totalPoisonCount > 0 ? `均次 ${(stats.totalPoisonCount / Math.max(currentTurn, 1)).toFixed(1)}` : '暂无投毒'}
          valueClass={stats.totalPoisonCount > 5 ? 'text-blood-300' : 'text-mystic-50'}
        />

        <StatItem
          icon={<FlaskConical className="w-4 h-4" />}
          label="未结算毒药"
          value={stats.unsettledPoisonCount.toString()}
          subValue={stats.unsettledPoisonCount > 0 ? '待发作中' : '全部已结算'}
          valueClass={stats.unsettledPoisonCount > 0 ? 'text-amber-400' : 'text-emerald-400'}
        />

        <StatItem
          icon={<Zap className="w-4 h-4" />}
          label="AP 已消耗"
          value={stats.totalConsumedAp.toString()}
          subValue={stats.totalApAvailable > 0 ? `占比 ${((stats.totalConsumedAp / Math.max(stats.totalApAvailable, 1)) * 100).toFixed(0)}%` : ''}
          valueClass="text-gold-400"
        />

        <StatItem
          icon={<Target className="w-4 h-4" />}
          label="最常被针对"
          value={stats.mostTargeted?.name ?? '—'}
          subValue={stats.mostTargeted ? `被针对 ${stats.mostTargeted.count} 次` : '尚无目标记录'}
          valueClass={stats.mostTargeted ? 'text-orange-400' : 'text-bone-500'}
        />

        <StatItem
          icon={<AlertTriangle className="w-4 h-4" />}
          label="濒死玩家"
          value={stats.dyingPlayers.length.toString()}
          subValue={
            stats.dyingPlayers.length > 0
              ? stats.dyingPlayers.slice(0, 2).map((p) => p.name).join('、') + (stats.dyingPlayers.length > 2 ? '…' : '')
              : '状态稳定'
          }
          valueClass={stats.dyingPlayers.length > 0 ? 'text-blood-300' : 'text-emerald-400'}
        />
      </div>

      {stats.totalPlayers > 0 && (
        <div>
          <div className="text-bone-400 text-[11px] mb-2 flex items-center gap-1.5">
            <TrendingUp className="w-3 h-3" />
            威胁评分榜
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {[...stats.threatScores]
              .sort((a, b) => b.score - a.score)
              .map((ts) => {
                const player = players.find((p) => p.id === ts.playerId)
                if (!player) return null
                const color = getThreatColor(ts.level)
                const targetCount = stats.targetCounts.get(player.name) ?? 0
                return (
                  <div
                    key={ts.playerId}
                    className={`rounded-md border px-2.5 py-1.5 ${color.bg} ${color.border} ${
                      !player.isAlive ? 'opacity-50' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className={`text-xs font-medium truncate ${player.isAlive ? 'text-bone-200' : 'text-bone-500 line-through'}`}>
                        {!player.isAlive && '💀 '}
                        {player.name}
                      </span>
                      <span className={`text-[10px] font-bold tabular-nums ${color.text}`}>
                        {ts.score}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 rounded-full bg-abyss-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            ts.level === 'critical'
                              ? 'bg-gradient-to-r from-blood-600 to-blood-300'
                              : ts.level === 'high'
                              ? 'bg-gradient-to-r from-orange-600 to-orange-300'
                              : ts.level === 'medium'
                              ? 'bg-gradient-to-r from-gold-600 to-gold-300'
                              : 'bg-gradient-to-r from-emerald-600 to-emerald-300'
                          }`}
                          style={{ width: `${ts.score}%` }}
                        />
                      </div>
                      <span className={`text-[9px] shrink-0 font-medium ${color.text}`}>
                        {getThreatLabel(ts.level)}
                      </span>
                    </div>
                    {targetCount > 0 && (
                      <div className="text-[9px] text-bone-500 mt-1">
                        🎯 被针对 {targetCount} 次
                      </div>
                    )}
                  </div>
                )
              })}
          </div>
        </div>
      )}

      {stats.dyingPlayers.length > 0 && (
        <div className="mt-3 pt-3 border-t border-blood-500/10">
          <div className="text-blood-300 text-[11px] mb-2 flex items-center gap-1.5 font-medium">
            <AlertTriangle className="w-3 h-3" />
            ⚠️ 濒死预警
          </div>
          <div className="flex flex-wrap gap-2">
            {stats.dyingPlayers.map((p) => {
              const hpRatio = p.hp / p.maxHp
              const totalPoisonDamage = getTotalPendingPoisonDamage(p, poisonDefs, poisonRecords)
              return (
                <div
                  key={p.id}
                  className="rounded-md px-2.5 py-1.5 bg-blood-900/30 border border-blood-500/30 flex items-center gap-2"
                >
                  <span className="text-blood-200 text-xs font-medium">{p.name}</span>
                  <span className="text-blood-400 text-[10px] tabular-nums">
                    HP {p.hp}/{p.maxHp} ({(hpRatio * 100).toFixed(0)}%)
                  </span>
                  {totalPoisonDamage > 0 && (
                    <span className="text-mystic-50 text-[10px]">
                      ☠️ 待发毒伤 {totalPoisonDamage}
                    </span>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
