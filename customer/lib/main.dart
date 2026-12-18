import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

const officialHost = 'https://saqqezfood.ir';
const _overrideKey = 'saqqezfood.hostOverride';

String startupHost(String? override) => override != null && validHost(override)
    ? Uri.parse(override).origin
    : officialHost;

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Ignore legacy server addresses from before the official domain launch.
  final saved = await SharedPreferencesAsync().getString(_overrideKey);
  runApp(Food(host: startupHost(saved)));
}

const red = Color(0xffc52c46);
String money(dynamic n) =>
    '${n.toString().replaceAllMapped(RegExp(r'(\d)(?=(\d{3})+$)'), (m) => '${m[1]},')} تومان';
bool validHost(String value) {
  final u = Uri.tryParse(value);
  return u != null &&
      u.scheme == 'https' &&
      u.host.isNotEmpty &&
      u.userInfo.isEmpty &&
      !u.hasQuery &&
      !u.hasFragment &&
      (u.path == '/' || u.path.isEmpty);
}

class Food extends StatelessWidget {
  const Food({super.key, required this.host});
  final String host;
  @override
  Widget build(BuildContext context) => MaterialApp(
    debugShowCheckedModeBanner: false,
    theme: ThemeData(
      colorScheme: ColorScheme.fromSeed(seedColor: red, primary: red),
      scaffoldBackgroundColor: const Color(0xfffff8f6),
    ),
    home: Store(host: host),
    builder: (c, w) =>
        Directionality(textDirection: TextDirection.rtl, child: w!),
  );
}

class Store extends StatefulWidget {
  const Store({super.key, required this.host});
  final String host;
  @override
  State<Store> createState() => _Store();
}

class _Store extends State<Store> {
  late String host = widget.host;
  String token = '',
      phone = '',
      city = 'سقز',
      search = '',
      page = 'home',
      error = '',
      payment = 'cash';
  bool demo = false,
      busy = false,
      polling = false,
      sent = false,
      offline = false;
  List shops = [], orders = [], qty = [], extras = [];
  Map shop = {}, options = {};
  final url = TextEditingController(),
      mobile = TextEditingController(),
      code = TextEditingController(),
      address = TextEditingController(),
      note = TextEditingController();
  late final Timer timer;
  late final AppLifecycleListener life;
  String revision = '';
  bool active = true;
  @override
  void initState() {
    super.initState();
    url.text = officialHost;
    timer = Timer.periodic(const Duration(seconds: 8), (_) => poll());
    life = AppLifecycleListener(
      onPause: () => active = false,
      onResume: () {
        active = true;
        poll();
      },
    );
    if (host.isNotEmpty) {
      poll();
    }
  }

  @override
  void dispose() {
    timer.cancel();
    life.dispose();
    for (final c in [url, mobile, code, address, note]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<dynamic> api(String path, [Map body = const {}]) async {
    final http = HttpClient()..connectionTimeout = const Duration(seconds: 8);
    try {
      final req = await http.postUrl(Uri.parse('$host/$path'));
      req.followRedirects = false;
      req.headers.set('Content-Type', 'application/json');
      req.add(utf8.encode(jsonEncode({...body, 'token': token})));
      final res = await req.close().timeout(const Duration(seconds: 16));
      final data = jsonDecode(
        await res
            .transform(utf8.decoder)
            .join()
            .timeout(const Duration(seconds: 12)),
      );
      if (data is Map && data['error'] != null) {
        throw data['error'].toString();
      }
      if (res.statusCode != 200 || data == null) {
        throw 'درخواست انجام نشد. اطلاعات، قیمت و اعتبار ورود را بررسی کنید.';
      }
      return data;
    } finally {
      http.close(force: true);
    }
  }

  Future<void> run(Future<void> Function() task) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = '';
    });
    try {
      await task();
    } catch (e) {
      error = e is String
          ? e
          : 'اتصال برقرار نشد. پیش از تلاش مجدد سفارش‌ها را بررسی کنید.';
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> poll() async {
    if (!active ||
        busy ||
        demo ||
        polling ||
        host.isEmpty ||
        !['home', 'orders'].contains(page)) {
      return;
    }
    final current = page, base = host, t = token;
    polling = true;
    try {
      final result = await api(
        current == 'orders' ? 'me' : 'menu',
        current == 'orders' ? {'since': revision} : {},
      );
      if (!mounted || busy || host != base || token != t || current != page) {
        return;
      }
      setState(() {
        offline = false;
        if (current == 'home') {
          shops = result;
        } else if (result['unchanged'] != true) {
          revision = result['orderRevision'] ?? '';
          orders = result['orders'];
        }
      });
    } catch (_) {
      if (mounted && host == base) setState(() => offline = true);
    } finally {
      polling = false;
    }
  }

  void go(String to) {
    setState(() {
      page = to;
      error = '';
    });
    poll();
  }

  void sample() {
    demo = true;
    shops = [
      for (final name in ['پیتزا باران', 'کافه ژوان'])
        {
          'name': name,
          'city': 'سقز',
          'open': true,
          'delivery': 30000,
          'items': [
            {
              'name': name.startsWith('کافه') ? 'ساندویچ مرغ' : 'پیتزا مخصوص',
              'price': 245000,
            },
            {'name': 'سالاد فصل', 'price': 95000},
          ],
          'extras': [
            {'name': 'نان اضافه', 'price': 10000, 'limit': 4},
            {'name': 'قاشق و چنگال', 'price': 0, 'limit': 5},
          ],
        },
    ];
    go('home');
  }

  void open(Map s) {
    shop = s;
    qty = List.filled(s['items'].length, 0);
    extras = List.filled((s['extras'] ?? []).length, 0);
    note.clear();
    payment = 'cash';
    go('cart');
  }

  int cost(List rows, List counts) {
    int n = 0;
    for (int i = 0; i < rows.length; i++) {
      n += (rows[i]['price'] as int) * (counts[i] as int);
    }
    return n;
  }

  int get total =>
      cost(shop['items'], qty) +
      cost(shop['extras'] ?? [], extras) +
      (shop['delivery'] as int);
  Future<void> checkout() async {
    if (demo) {
      page = 'checkout';
      return;
    }
    if (token.isEmpty) {
      page = 'login';
      return;
    }
    options = await api('paymentOptions');
    page = 'checkout';
  }

  Future<void> submit() async {
    if (demo) {
      orders.insert(0, {
        'shop': shop['name'],
        'total': total,
        'status': 'نمونه • ثبت واقعی نشده',
        'id': 'DEMO',
      });
      page = 'orders';
      return;
    }
    if (address.text.trim().isEmpty) throw 'نشانی را وارد کنید';
    final result = await api('buy', {
      'phone': phone,
      'shop': shop['id'],
      'city': shop['city'],
      'courier': shop['courier'],
      'address': address.text.trim(),
      'note': note.text.trim(),
      'payment': payment,
      'total': total,
      'qty': qty,
      'extras': [
        for (int i = 0; i < extras.length; i++)
          if (extras[i] > 0) {'id': shop['extras'][i]['id'], 'qty': extras[i]},
      ],
    });
    page = 'orders';
    if (result['redirect'] != null) {
      final u = Uri.parse(result['redirect']);
      if (u.origin != 'https://gateway.zibal.ir' ||
          !await launchUrl(u, mode: LaunchMode.externalApplication)) {
        throw 'درگاه باز نشد. سفارش‌ها را بررسی کنید.';
      }
    } else {
      orders.insert(0, {
        'shop': shop['name'],
        'total': total,
        'id': result['id'],
        'status': 'جدید',
      });
    }
  }

  Widget action(String label, VoidCallback f) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6),
    child: FilledButton(onPressed: busy ? null : f, child: Text(label)),
  );
  Widget field(
    String label,
    TextEditingController c, {
    int? max,
    bool number = false,
  }) => Padding(
    padding: const EdgeInsets.only(top: 12),
    child: TextField(
      controller: c,
      enabled: !busy,
      maxLength: max,
      keyboardType: number ? TextInputType.number : TextInputType.text,
      decoration: InputDecoration(
        labelText: label,
        border: const OutlineInputBorder(),
      ),
    ),
  );
  List<Widget> items(List rows, List counts) => [
    for (int i = 0; i < rows.length; i++)
      Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(rows[i]['name']),
                    Text(
                      rows[i]['sold'] == true
                          ? 'ناموجود'
                          : money(rows[i]['price']),
                    ),
                  ],
                ),
              ),
              IconButton(
                onPressed:
                    busy ||
                        rows[i]['sold'] == true ||
                        counts[i] >= (rows[i]['limit'] ?? 30)
                    ? null
                    : () => setState(() => counts[i]++),
                icon: const Icon(Icons.add_circle, color: red),
              ),
              Text('${counts[i]}'),
              IconButton(
                onPressed: busy || counts[i] == 0
                    ? null
                    : () => setState(() => counts[i]--),
                icon: const Icon(Icons.remove),
              ),
            ],
          ),
        ),
      ),
  ];
  List<Widget> content() {
    if (host.isEmpty && !demo) {
      return [
        const SizedBox(height: 32),
        const Icon(Icons.room_service, size: 88, color: red),
        const Text(
          'سفارش غذا در سقز',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 24),
        action('مشاهده نسخه نمایشی', sample),
        const Text('در نسخه نمایشی پیامک، پرداخت و سفارش واقعی انجام نمی‌شود.'),
        field('نشانی سرور HTTPS', url),
        action(
          'اتصال به سقز فود',
          () => run(() async {
            final value = url.text.trim();
            if (!validHost(value)) throw 'دامنه معتبر با https وارد کنید';
            host = Uri.parse(value).origin;
            try {
              shops = await api('menu') as List;
              await SharedPreferencesAsync().setString(_overrideKey, host);
            } catch (_) {
              host = '';
              rethrow;
            }
          }),
        ),
      ];
    }
    switch (page) {
      case 'login':
        return [
          Text('ورود با فراز اس‌ام‌اس • $host'),
          if (!sent) ...[
            field('شماره موبایل', mobile, number: true),
            action(
              'ارسال کد',
              () => run(() async {
                phone = mobile.text.trim();
                await api('otp', {'phone': phone});
                sent = true;
              }),
            ),
          ] else ...[
            Text(phone),
            field('کد تأیید', code, number: true),
            action(
              'ورود',
              () => run(() async {
                token = (await api('verify', {
                  'phone': phone,
                  'code': code.text.trim(),
                }))['token'];
                sent = false;
                code.clear();
                if (shop.isEmpty) {
                  page = 'orders';
                  orders = (await api('me'))['orders'];
                } else {
                  await checkout();
                }
              }),
            ),
            TextButton(
              onPressed: busy ? null : () => setState(() => sent = false),
              child: const Text('تغییر شماره'),
            ),
          ],
        ];
      case 'orders':
        return [
          const Text('سفارش‌های من • پیگیری خودکار'),
          if (orders.isEmpty) const Text('هنوز سفارشی پیدا نشد'),
          for (final o in orders)
            Card(
              child: ListTile(
                title: Text(o['shop']),
                subtitle: SelectableText(
                  "${o['status']} • ${money(o['total'])}\n${o['id']}",
                ),
              ),
            ),
          action('بازگشت به خانه', () => go('home')),
        ];
      case 'cart':
        return [
          Text(shop['name'], style: const TextStyle(fontSize: 24)),
          ...items(shop['items'], qty),
          if (extras.isNotEmpty) ...[
            const Text('اقلام جانبی'),
            ...items(shop['extras'], extras),
          ],
          field('توضیحات مشتری', note, max: 500),
          Text('ارسال • ${money(shop["delivery"])}'),
          if (qty.any((n) => n > 0))
            action('ادامه • ${money(total)}', () => run(checkout)),
        ];
      case 'checkout':
        return [
          Text(shop['name']),
          field('نشانی تحویل', address, max: 400),
          for (final e in {
            'cash': 'نقدی هنگام تحویل',
            if (!demo && options['pos'] == true) 'pos': 'کارتخوان هنگام تحویل',
            if (!demo && options['online'] == true) 'zibal': 'پرداخت با زیبال',
            if (!demo && (options['balance'] ?? 0) >= total)
              'wallet': 'کیف پول',
          }.entries)
            ListTile(
              leading: Icon(
                payment == e.key
                    ? Icons.radio_button_checked
                    : Icons.radio_button_off,
              ),
              title: Text(e.value),
              onTap: busy ? null : () => setState(() => payment = e.key),
            ),
          action(
            '${demo ? "ثبت آزمایشی" : "ثبت سفارش"} • ${money(total)}',
            () => run(submit),
          ),
        ];
      default:
        final cities = {city, for (final s in shops) s['city'] as String};
        return [
          if (offline && !demo)
            action('تلاش دوباره برای اتصال به $host', () => poll()),
          Wrap(
            spacing: 8,
            children: [
              for (final c in cities)
                ChoiceChip(
                  label: Text(c),
                  selected: c == city,
                  onSelected: (_) => setState(() => city = c),
                ),
            ],
          ),
          TextField(
            decoration: const InputDecoration(
              prefixIcon: Icon(Icons.search),
              hintText: 'جست‌وجوی رستوران یا غذا',
            ),
            onChanged: (v) => setState(() => search = v.trim()),
          ),
          const SizedBox(height: 16),
          for (final s in shops)
            if (s['city'] == city &&
                (s['name'].contains(search) ||
                    s['items'].any((x) => x['name'].contains(search))))
              Card(
                clipBehavior: Clip.antiAlias,
                child: Column(
                  children: [
                    if ((s['image'] ?? '') != '')
                      Image.network(
                        Uri.parse(host).resolve(s['image']).toString(),
                        height: 128,
                        width: double.infinity,
                        fit: BoxFit.cover,
                        errorBuilder: (_, _, _) => const SizedBox.shrink(),
                      ),
                    ListTile(
                      title: Text(s['name']),
                      subtitle: Text(
                        s['open'] ? 'ارسال • ${money(s["delivery"])}' : 'بسته',
                      ),
                      trailing: const Icon(Icons.chevron_left),
                      onTap: !s['open'] || busy
                          ? null
                          : () {
                              if ((s['zones'] ?? []).isNotEmpty) {
                                run(() async {
                                  await launchUrl(
                                    Uri.parse('$host/#${s["id"]}'),
                                    mode: LaunchMode.externalApplication,
                                  );
                                });
                              } else {
                                open(s);
                              }
                            },
                    ),
                  ],
                ),
              ),
          if (!demo)
            action(
              'نقشه، رزرو و امکانات کامل وب',
              () => launchUrl(
                Uri.parse(host),
                mode: LaunchMode.externalApplication,
              ),
            ),
          action('سفارش‌های من', () {
            shop = {};
            go(demo || token.isNotEmpty ? 'orders' : 'login');
          }),
          TextButton(
            onPressed: busy
                ? null
                : () => run(() async {
                    if (token.isNotEmpty) {
                      try {
                        await api('logout');
                      } catch (_) {}
                    }
                    await SharedPreferencesAsync().remove(_overrideKey);
                    url.text = officialHost;
                    host = token = phone = search = revision = '';
                    demo = offline = sent = false;
                    orders = [];
                    shops = [];
                    shop = {};
                    address.clear();
                    mobile.clear();
                    code.clear();
                    note.clear();
                  }),
            child: Text(demo ? 'خروج از نسخه نمایشی' : 'خروج و تغییر سرور'),
          ),
        ];
    }
  }

  void back() {
    if (!busy) {
      if (page == 'home') {
        search = '';
        demo = false;
        orders = [];
        shops = [];
        shop = {};
        address.clear();
        note.clear();
      }
      go(
        page == 'checkout' || (page == 'login' && shop.isNotEmpty)
            ? 'cart'
            : 'home',
      );
      if (page == 'home') {
        search = '';
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final root = page == 'home' && !demo;
    return PopScope(
      canPop: root && !busy,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) back();
      },
      child: Scaffold(
        appBar: AppBar(
          centerTitle: true,
          backgroundColor: Colors.white,
          title: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Flexible(
                child: Image.asset(
                  'assets/saqqez-logo.png',
                  height: 48,
                  fit: BoxFit.contain,
                  semanticLabel: 'سقز فود',
                ),
              ),
              if (demo) const Text(' • نمایشی'),
            ],
          ),
          leading: root ? null : BackButton(onPressed: back),
        ),
        body: SafeArea(
          child: Column(
            children: [
              if (busy) const LinearProgressIndicator(),
              if (error.isNotEmpty || offline)
                Text(
                  error.isNotEmpty
                      ? error
                      : 'اتصال قطع شده، در حال تلاش دوباره',
                  style: const TextStyle(color: red),
                ),
              Expanded(
                child: ListView(
                  key: ValueKey('$page$demo$host'),
                  padding: const EdgeInsets.all(16),
                  children: content(),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
