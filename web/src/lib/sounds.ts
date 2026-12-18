/**
 * Focus sounds: one looping <audio> element, faded in and out.
 *
 * A single element is reused rather than one per sound, so switching sounds
 * cannot leave two tracks playing over each other. Volume is ramped in small
 * steps because setting it directly produces an audible click.
 */
import type { SoundKey } from './types'

export const SOUND_OPTIONS: { key: SoundKey; label: string }[] = [
  { key: 'off', label: 'Off' },
  { key: 'rain', label: 'Rain' },
  { key: 'brown_noise', label: 'Brown noise' },
  { key: 'lofi', label: 'Lo-fi' },
  { key: 'waves', label: 'Waves' },
  { key: 'cafe', label: 'Café' },
]

const SOUND_FILES: Record<Exclude<SoundKey, 'off'>, string> = {
  rain: '/sounds/rain.wav',
  brown_noise: '/sounds/brown-noise.wav',
  lofi: '/sounds/lofi.wav',
  waves: '/sounds/waves.wav',
  cafe: '/sounds/cafe.wav',
}

const FADE_MS = 600
const FADE_STEPS = 24

class FocusSoundPlayer {
  private element: HTMLAudioElement | null = null
  private current: SoundKey = 'off'
  private targetVolume = 0.5
  private fadeTimer: number | null = null

  private ensureElement(): HTMLAudioElement {
    if (!this.element) {
      const audio = new Audio()
      audio.loop = true
      audio.preload = 'auto'
      audio.volume = 0
      this.element = audio
    }
    return this.element
  }

  private clearFade(): void {
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer)
      this.fadeTimer = null
    }
  }

  /** Ramp volume to `to`, then run `onDone`. */
  private fade(to: number, onDone?: () => void): void {
    const audio = this.ensureElement()
    this.clearFade()

    const from = audio.volume
    const delta = (to - from) / FADE_STEPS
    let step = 0

    this.fadeTimer = window.setInterval(() => {
      step += 1
      const next = step >= FADE_STEPS ? to : from + delta * step
      audio.volume = Math.min(1, Math.max(0, next))
      if (step >= FADE_STEPS) {
        this.clearFade()
        onDone?.()
      }
    }, FADE_MS / FADE_STEPS)
  }

  /**
   * Switch to `sound`. Returns false when the browser refused playback, which
   * happens until the user has interacted with the page.
   */
  async play(sound: SoundKey): Promise<boolean> {
    if (sound === 'off') {
      this.stop()
      return true
    }
    if (sound === this.current && this.element && !this.element.paused) {
      this.fade(this.targetVolume)
      return true
    }

    const audio = this.ensureElement()
    const source = SOUND_FILES[sound]

    const swap = async () => {
      audio.src = source
      audio.volume = 0
      try {
        await audio.play()
        this.current = sound
        this.fade(this.targetVolume)
        return true
      } catch {
        this.current = 'off'
        return false
      }
    }

    if (this.current !== 'off' && !audio.paused) {
      // Fade the old track out first so the change is not jarring.
      return await new Promise<boolean>((resolve) => {
        this.fade(0, () => {
          void swap().then(resolve)
        })
      })
    }
    return await swap()
  }

  stop(): void {
    const audio = this.element
    this.current = 'off'
    if (!audio || audio.paused) return
    this.fade(0, () => {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
    })
  }

  /** Pause without forgetting which sound was playing. */
  suspend(): void {
    const audio = this.element
    if (!audio || audio.paused) return
    this.fade(0, () => audio.pause())
  }

  async resume(): Promise<void> {
    const audio = this.element
    if (!audio || this.current === 'off') return
    try {
      await audio.play()
      this.fade(this.targetVolume)
    } catch {
      /* the user can press play again */
    }
  }

  setVolume(volume: number): void {
    this.targetVolume = Math.min(1, Math.max(0, volume))
    const audio = this.element
    if (audio && !audio.paused && this.fadeTimer === null) {
      audio.volume = this.targetVolume
    }
  }

  get playing(): SoundKey {
    return this.current
  }
}

/** One player for the whole app. */
export const focusSound = new FocusSoundPlayer()
