import 'package:customer/main.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  test('Default and fallback use the official HTTPS origin', () {
    for (final saved in [null, '', 'http://saqqezfood.ir', 'invalid']) {
      expect(startupHost(saved), 'https://saqqezfood.ir');
    }
    expect(startupHost('https://food.example/'), 'https://food.example');
  });
  test('Only HTTPS origins', () {
    expect(validHost('https://food.example'), isTrue);
    for (final x in [
      'http://food.example',
      'https://foo@example.com',
      'https://example.com/a',
    ]) {
      expect(validHost(x), isFalse);
    }
  });
  testWidgets('demo order stays local', (tester) async {
    tester.view.physicalSize = const Size(1000, 1800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(const Food(host: ''));
    Future<void> tap(String label) async {
      await tester.tap(find.text(label));
      await tester.pumpAndSettle();
    }

    await tap('مشاهده نسخه نمایشی');
    await tap('پیتزا باران');
    for (final index in [0, 2, 3]) {
      await tester.tap(find.byIcon(Icons.add_circle).at(index));
      await tester.pumpAndSettle();
    }
    await tap('ادامه • 285,000 تومان');
    await tap('ثبت آزمایشی • 285,000 تومان');
    expect(find.textContaining('ثبت واقعی نشده'), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
  });
}
