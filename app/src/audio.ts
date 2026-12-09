import { Howl, Howler } from 'howler';

export type SfxName =
  | 'jump'
  | 'duck'
  | 'token'
  | 'dodge'
  | 'hit'
  | 'overtime'
  | 'click'
  | 'lane';

function resolvePublicUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
}

const SFX_FILES: Record<SfxName, string> = {
  jump: 'assets/audio/sfx_jump.wav',
  duck: 'assets/audio/sfx_duck.wav',
  token: 'assets/audio/sfx_token.wav',
  dodge: 'assets/audio/sfx_dodge.wav',
  hit: 'assets/audio/sfx_hit.wav',
  overtime: 'assets/audio/sfx_overtime.wav',
  click: 'assets/audio/sfx_click.wav',
  lane: 'assets/audio/sfx_lane.wav',
};

export class AudioManager {
  private bgm: Howl | null = null;
  private sfx: Partial<Record<SfxName, Howl>> = {};
  private unlocked = false;
  private muted = false;

  public unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;

    this.bgm = new Howl({
      src: [resolvePublicUrl('assets/audio/bgm_plaza.mp3')],
      loop: true,
      volume: 0.34,
      html5: false,
    });

    (Object.keys(SFX_FILES) as SfxName[]).forEach((key) => {
      this.sfx[key] = new Howl({
        src: [resolvePublicUrl(SFX_FILES[key])],
        volume: key === 'lane' ? 0.35 : 0.62,
      });
    });

    if (!this.muted) {
      this.bgm.play();
    }
  }

  public playSfx(name: SfxName, rate = 1.0): void {
    if (!this.unlocked || this.muted) return;
    const sound = this.sfx[name];
    if (!sound) return;
    const id = sound.play();
    if (rate !== 1.0) {
      sound.rate(rate, id);
    }
  }

  public setBgmRate(rate: number): void {
    if (this.bgm) {
      this.bgm.rate(Math.max(0.85, Math.min(1.28, rate)));
    }
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    Howler.mute(this.muted);
    if (!this.muted && this.unlocked && this.bgm && !this.bgm.playing()) {
      this.bgm.play();
    }
    return this.muted;
  }

  public isMuted(): boolean {
    return this.muted;
  }
}
