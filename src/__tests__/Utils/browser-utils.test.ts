import { Browsers } from '../../Utils/browser-utils'

describe('Browsers.androidPhone', () => {
	it('returns an Android-phone identity triple', () => {
		expect(Browsers.androidPhone('Chrome')).toEqual(['Chrome', 'Android', '15'])
		expect(Browsers.androidPhone('Firefox')).toEqual(['Firefox', 'Android', '15'])
	})
})
