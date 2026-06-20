import { useMemo } from 'react'
import { useGameStore } from '@/store/gameStore'
import type { Player } from '@/types/game'
import { STATUS_EFFECT_INFO } from '@/types/game'
import { calculateThreatScore, isDyingPlayer, getTotalPendingPoisonDamage } from './TrialStats'
import type { PoisonStackLike } from './TrialStats'

interface PlayerCardProps {
  player: Player
  onClick: () => void
}

export default function PlayerCard({ player, onClick }: PlayerCardProps) {
  const hpPercent = Math.max(0, Math.min(100, (player.hp / player.maxHp) * 100))
  const apPercent = Math.max(0, Math.min(100, (player.actionPoints / player.maxActionPoints) * 100))

  const poisonRecords = useGameStore((s) => s.poisonRecords)
  const commands = useGameStore((s) => s.commands)
  const snapshots = useGameStore((s) => s.snapshots)
  const currentTurn = useGameStore((s) => s.currentTurn)
  const poisonDefs = useGameStore((s) => s.poisonDefinitions)

  const { threat, isDying, mergedStackCount } = useMemo(() => {
    const targetCounts = new Map<string, number>()
    for (const snap of snapshots) {
      for (const cmd of snap.commands) {
        if (cmd.target && cmd.targetName) {
          targetCounts.set(cmd.targetName, (targetCounts.get(cmd.targetName) ?? 0) + 1)
        }
      }
    }
    for (const cmd of commands) {
      if (cmd.target && cmd.targetName) {
        targetCounts.set(cmd.targetName, (targetCounts.get(cmd.targetName) ?? 0) + 1)
      }
    }

    const seenKeys = new Set(player.poisonStacks.map((s) => `${s.poisonType}|${s.source}|${s.triggerTurn}|${s.doses}`))
    let extraCount = 0
    for (const rec of poisonRecords) {
      if (rec.isSettled || rec.targetId !== player.id) continue
      const key = `${rec.poisonType}|${rec.attackerName}|${rec.triggerTurn}|${rec.doses}`
      if (!seenKeys.has(key)) {
        extraCount += 1
        seenKeys.add(key)
      }
    }

    return {
      threat: calculateThreatScore(player, {
        totalPoisonAttacks: poisonRecords.length,
        targetCounts,
        currentTurn,
        poisonDefs,
        poisonRecords,
      }),
      isDying: isDyingPlayer(player, poisonDefs, currentTurn, poisonRecords),
      mergedStackCount: player.poisonStacks.length + extraCount,
    }
  }, [player, poisonRecords, commands, snapshots, currentTurn, poisonDefs])

  const threatConfig = {
    critical: { label: '极危', color: 'text-blood-300', bg: 'bg-blood-900/50', border: 'border-blood-500/50' },
    high: { label: '高危', color: 'text-orange-400', bg: 'bg-orange-900/40', border: 'border-orange-500/40' },
    medium: { label: '中危', color: 'text-gold-400', bg: 'bg-gold-900/40', border: 'border-gold-500/40' },
    low: { label: '低危', color: 'text-emerald-400', bg: 'bg-emerald-900/40', border: 'border-emerald-500/40' },
  } as const

  const tCfg = threatConfig[threat.level]

  return (
    <div
      onClick={onClick}
      className={`card-abyss border-gold-glow rounded-lg p-3 cursor-pointer transition-all duration-200 hover:scale-[1.02] ${
        !player.isAlive ? 'opacity-60' : ''
      }`}
    >
      <div className="flex items-center justify-between mb-2 gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <h3
            className={`font-serif font-bold text-sm truncate ${
              !player.isAlive ? 'text-blood-300 line-through' : 'text-gold-400'
            }`}
          >
            {!player.isAlive && '💀 '}
            {player.name}
          </h3>
          {isDying && player.isAlive && (
            <span className="shrink-0 text-[9px] px-1 py-0.5 rounded bg-blood-900/50 border border-blood-500/50 text-blood-300 font-medium animate-pulse">
              ⚠️濒死
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded border ${tCfg.bg} ${tCfg.border} ${tCfg.color}`}
            title={`威胁评分: ${threat.score}/100`}
          >
            {tCfg.label} {threat.score}
          </span>
          <span className="text-bone-400 text-xs">{player.position}</span>
        </div>
      </div>

      <div className="mb-1.5">
        <div className="flex items-center justify-between text-xs mb-0.5">
          <span className="text-blood-300">HP</span>
          <span className="text-blood-200 tabular-nums">
            {player.hp}/{player.maxHp}
          </span>
        </div>
        <div className="h-2 rounded-full bg-abyss-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-blood-600 to-blood-400 transition-all duration-300"
            style={{ width: `${hpPercent}%` }}
          />
        </div>
      </div>

      <div className="mb-2">
        <div className="flex items-center justify-between text-xs mb-0.5">
          <span className="text-gold-300">AP</span>
          <span className="text-gold-200 tabular-nums">
            {player.actionPoints}/{player.maxActionPoints}
          </span>
        </div>
        <div className="h-2 rounded-full bg-abyss-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-gold-700 to-gold-400 transition-all duration-300"
            style={{ width: `${apPercent}%` }}
          />
        </div>
      </div>

      {player.statusEffects.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-2">
          {player.statusEffects.map((effect) => {
            const info = STATUS_EFFECT_INFO[effect.type]
            if (!info) return null
            return (
              <span
                key={effect.type}
                className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: `${info.color}20`,
                  color: info.color,
                  border: `1px solid ${info.color}40`,
                }}
              >
                {info.icon} {info.label}
              </span>
            )
          })}
        </div>
      )}

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {mergedStackCount > 0 && (
            <span className="text-mystic-50 text-xs font-medium">
              ☠️ ×{mergedStackCount}
            </span>
          )}
          <span className="text-bone-400 text-[10px]">
            敏捷 {player.agility}
          </span>
        </div>
      </div>
    </div>
  )
}
