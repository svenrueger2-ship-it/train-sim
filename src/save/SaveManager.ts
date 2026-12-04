/** Speicherstände im localStorage (Slots + Autosave). Format: JSON aus World.serialize(). */
import { World } from '../sim/World';

const PREFIX = 'rlt-save:';
export interface SlotInfo { key: string; name: string; date: string; saved: string; money: number }

export class SaveManager {
  static available(): boolean { try { localStorage.setItem('rlt-test', '1'); localStorage.removeItem('rlt-test'); return true; } catch { return false; } }
  static list(): SlotInfo[] {
    const out: SlotInfo[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)!; if (!k.startsWith(PREFIX + 'meta:')) continue;
        out.push({ key: k.slice((PREFIX + 'meta:').length), ...JSON.parse(localStorage.getItem(k)!) });
      }
    } catch { /* kein Speicher */ }
    return out.sort((a, b) => b.saved.localeCompare(a.saved));
  }
  static save(w: World, slot: string, name: string): boolean {
    try {
      localStorage.setItem(PREFIX + slot, JSON.stringify(w.serialize()));
      const now = new Date();
      localStorage.setItem(PREFIX + 'meta:' + slot, JSON.stringify({ name, date: w.dateString(), saved: `${now.toLocaleDateString('de-DE')} ${now.toLocaleTimeString('de-DE').slice(0, 5)}`, money: w.finance.money }));
      return true;
    } catch { return false; }
  }
  static load(slot: string): World | null {
    try { const d = localStorage.getItem(PREFIX + slot); return d ? World.load(JSON.parse(d)) : null; } catch (e) { console.error(e); return null; }
  }
  static remove(slot: string) { try { localStorage.removeItem(PREFIX + slot); localStorage.removeItem(PREFIX + 'meta:' + slot); } catch { /* */ } }
  static exportJson(w: World) { return JSON.stringify(w.serialize()); }
}
