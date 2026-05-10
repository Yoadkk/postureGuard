export class BeepPlayer {
  private audioContext: AudioContext | null = null

  async prime() {
    if (typeof window === 'undefined') {
      return
    }

    if (!this.audioContext) {
      this.audioContext = new AudioContext()
    }

    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume()
    }
  }

  async playBeep() {
    await this.prime()

    if (!this.audioContext) {
      return
    }

    const oscillator = this.audioContext.createOscillator()
    const gainNode = this.audioContext.createGain()
    const now = this.audioContext.currentTime

    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(880, now)
    oscillator.frequency.exponentialRampToValueAtTime(660, now + 0.18)

    gainNode.gain.setValueAtTime(0.0001, now)
    gainNode.gain.exponentialRampToValueAtTime(0.18, now + 0.02)
    gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.22)

    oscillator.connect(gainNode)
    gainNode.connect(this.audioContext.destination)

    oscillator.start(now)
    oscillator.stop(now + 0.24)
  }

  dispose() {
    void this.audioContext?.close()
    this.audioContext = null
  }
}
