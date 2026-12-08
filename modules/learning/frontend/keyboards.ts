import type { DeckSettings } from '../contracts'

export const keyboards: Record<DeckSettings['keyboard'], string[]> = {
  ru: ['й ц у к е н г ш щ з х ъ', 'ф ы в а п р о л д ж э', 'я ч с м и т ь б ю ё'],
  en: ['q w e r t y u i o p', 'a s d f g h j k l', 'z x c v b n m'],
  hy: ['խ վ է ր տ ե ը ի ո պ չ ջ', 'ա ս դ ֆ ք հ ճ կ լ թ փ', 'զ ց գ բ ն մ շ ղ ծ ժ ձ յ օ ու և'],
}
export const commonKeys = '1 2 3 4 5 6 7 8 9 0 - . , ? ! ' + "'"
export const keyboardLanguage = { ru: 'Русская', en: 'Английская', hy: 'Армянская' }
