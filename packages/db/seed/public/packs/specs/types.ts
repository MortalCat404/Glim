export interface SeedAssetSpec {
  specPoints: readonly string[]
  askAi: string
  easing?: string
  spring?: { stiffness?: number; damping?: number; mass?: number }
  displacement?: { x: number; y: number }
}
