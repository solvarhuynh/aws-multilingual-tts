import assert from 'node:assert/strict';
import test from 'node:test';
import { appScreen, appScreens, webPage } from '../../shared/browser-layout';

test('Xoay màn hình giữ đúng trang giữa giao diện web và app, gồm cả Live', () => {
  for (const [page, route] of Object.entries(appScreens)) {
    assert.equal(appScreen(`#${page}`), route);
    assert.equal(webPage(route), page);
  }
  assert.equal(appScreen('#live'), '/live');
  assert.equal(webPage('/recording'), 'library');
  assert.equal(webPage('/khong-co'), undefined);
});
