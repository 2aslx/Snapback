import 'dart:convert';

class PhotoItem {
  PhotoItem({
    required this.id,
    this.fileKey,
    required this.date,
    required this.place,
    this.food = const [],
    this.people = '',
    this.background = '',
    this.weather = '알 수 없음',
    this.time = '알 수 없음',
    this.caption = '',
    this.emoji = '🖼️',
    this.gps,
    this.exif = false,
    this.thumbDataUrl,
    this.hidden = false,
    this.assetId,
    this.assetW,
    this.assetH,
    this.previewKey,
    this.takenAtMs,
    this.analysisVersion = 1,
    this.imageType = '',
    this.sourcePlatform = '',
    this.semanticCategory = const [],
    this.mainTopic = '',
    this.contentSummary = '',
    this.extractedText = '',
    this.inferredPurpose = '',
    this.searchKeywords = const [],
    this.suggestedRecordType = '',
    this.structuredData = const {},
    this.recallKeywords = const [],
    this.recallPending = const [],
    this.recallPhrase = '',
    this.topics = const [],
    this.subjects = const [],
    this.objects = const [],
    this.visual = const [],
    this.style = const [],
  });

  final int id;
  final String? fileKey;
  final String date;
  final String place;
  final List<String> food;
  final String people;
  final String background;
  final String weather;
  final String time;
  final String caption;
  final String emoji;

  /// 디자인(index.html)의 라인 아이콘 이름. 데모 사진은 emoji 에 대응, 업로드 사진은 'image'.
  String get icon => const {
        '🍰': 'cake',
        '🥐': 'bread',
        '🍓': 'bowl',
        '🍵': 'cup',
        '🌸': 'flower',
        '🍝': 'bowl',
        '🎄': 'tree',
        '🌅': 'sunset',
        '🧱': 'building',
        '☕': 'cup',
        '🛍️': 'bag',
      }[emoji] ??
      'image';
  final List<double>? gps;
  final bool exif;
  final String? thumbDataUrl;
  bool hidden;

  /// iOS 사진 보관함 원본 ID (PHAsset.localIdentifier) — 화면 표시 때 원본에서 불러옴
  final String? assetId;
  final int? assetW;
  final int? assetH;

  /// 웹: IndexedDB 에 저장한 1080px 미리보기 키
  final String? previewKey;

  /// 촬영 시각 (ms). '그날의 사진' 대표사진(가장 가까운 시각) 계산용. 기존 데이터에는 없을 수 있음.
  final int? takenAtMs;

  // ── 분석 v2 (구버전 데이터는 기본값: analysisVersion 1, 나머지 빈 값) ──
  /// 1 = 기존(캡션·장소·인물 등), 2 = 시각·의미·정보 추출·라이프로깅 분석
  final int analysisVersion;

  /// photo · screenshot · document · shopping_list · recipe · certificate · receipt · health_report …
  final String imageType;

  /// 유튜브 쇼츠, 인스타그램 등 (확인될 때만)
  final String sourcePlatform;
  final List<String> semanticCategory;
  final String mainTopic;
  final String contentSummary;

  /// 핵심 글자 발췌 (기기 저장 최대 600자)
  final String extractedText;

  /// AI 가 추정한 저장 목적 (확정 아님)
  final String inferredPurpose;
  final List<String> searchKeywords;

  /// moment · place · taste · shopping · document · info
  final String suggestedRecordType;

  /// 유형별 구조화 정보 (예: 제품 목록, 시험명·등급, 항목·수치·단위). 기기 저장 최대 약 1.5KB
  final Map<String, dynamic> structuredData;

  /// '맞아요'로 찾은 기억에서 뽑은 **확정** 키워드 — 서로 다른 두 검색에서 나온 낱말 (최근 것이 앞, 최대 12개).
  /// 다시 분석해도 유지되고, 검색·앨범 때 사진 정보와 함께 AI 에 보내 순위에 쓴다.
  final List<String> recallKeywords;

  /// **대기** 키워드 — 한 번만 나온 낱말 (잘못 기억했을 수 있음). 기기에만 저장하고 AI·순위에는 쓰지 않는다.
  /// 다른 검색에서 같은 사진을 '맞아요' 하며 같은 낱말이 또 나오면 확정으로 옮긴다. 최대 20개.
  final List<String> recallPending;

  /// 마지막으로 이 사진을 찾을 때 쓴 기억 문장 (같은 문장으로 다시 찾으면 바로 1순위)
  final String recallPhrase;

  // ── 분석 v3: AI 내부 검색용 분류 (사용자용 앨범 카테고리와 별개) ──
  /// 핵심 주제 1~3개 — 이 이미지가 '무엇에 관한' 이미지인지 (여러 주제면 여러 개)
  final List<String> topics;

  /// 핵심 피사체 1~3개
  final List<String> subjects;

  /// 부수적인 객체 (배경·가장자리)
  final List<String> objects;

  /// 시각적 특징 (색·소재·패턴·질감)
  final List<String> visual;

  /// 스타일·분위기
  final List<String> style;

  /// '맞아요'로 찾은 키워드 반영: 대기에 있던 낱말이 다시 나오면 확정, 처음 나온 낱말은 대기.
  /// 같은 문장으로 다시 찾은 경우는 '다른 검색'이 아니므로 확정하지 않는다.
  PhotoItem withRecall(List<String> keywords, String phrase) {
    String norm(String v) => v.replaceAll(RegExp(r'\s+'), '').toLowerCase();
    final sameSearch =
        recallPhrase.isNotEmpty && norm(recallPhrase) == norm(phrase);
    final confirmed = [...recallKeywords];
    final pending = [...recallPending];
    for (final k in keywords.map((e) => e.trim()).toSet()) {
      if (k.isEmpty) continue;
      if (confirmed.remove(k)) {
        confirmed.insert(0, k); // 이미 확정 → 최근으로
      } else if (!sameSearch && pending.remove(k)) {
        confirmed.insert(0, k); // 다른 검색에서 또 나옴 → 확정
      } else {
        pending
          ..remove(k)
          ..insert(0, k); // 처음 나옴 → 대기
      }
    }
    return PhotoItem.fromJson({
      ...toJson(),
      'rk': confirmed.take(12).toList(),
      'rp': pending.take(20).toList(),
      'rq': _cut(phrase.trim(), 120),
    });
  }

  /// 글자가 많은 정보성 이미지 (사진 정보 카드를 정보 중심으로 표시)
  bool get isInfoImage => kTextDenseTypes.contains(imageType);

  Map<String, dynamic> toJson({bool includeThumb = true}) => {
        'id': id,
        if (fileKey != null) 'key': fileKey,
        'date': date,
        'place': place,
        'food': food,
        'people': people,
        'background': background,
        'weather': weather,
        'time': time,
        if (caption.isNotEmpty) 'caption': caption,
        'e': emoji,
        if (gps != null) 'gps': gps,
        'exif': exif,
        if (includeThumb && thumbDataUrl != null) 'thumb': thumbDataUrl,
        if (hidden) 'hidden': true,
        // 기기 저장용 필드 (AI 요청에는 보내지 않음)
        if (includeThumb && assetId != null) 'asset': assetId,
        if (includeThumb && assetW != null) 'aw': assetW,
        if (includeThumb && assetH != null) 'ah': assetH,
        if (includeThumb && previewKey != null) 'pv': previewKey,
        if (includeThumb && takenAtMs != null) 'ts': takenAtMs,
        // 분석 v2: 검색·앨범에는 의미 필드(요약된 글자 포함)만, 구조화 정보는 기기에만 저장
        if (analysisVersion > 1) 'v': analysisVersion,
        if (imageType.isNotEmpty) 'type': imageType,
        if (sourcePlatform.isNotEmpty) 'src': sourcePlatform,
        if (semanticCategory.isNotEmpty) 'cat': semanticCategory,
        if (mainTopic.isNotEmpty) 'topic': mainTopic,
        if (contentSummary.isNotEmpty) 'summary': contentSummary,
        if (extractedText.isNotEmpty)
          'text': includeThumb ? extractedText : _cut(extractedText, 240),
        if (searchKeywords.isNotEmpty) 'kw': searchKeywords,
        if (includeThumb && inferredPurpose.isNotEmpty) 'purpose': inferredPurpose,
        if (includeThumb && suggestedRecordType.isNotEmpty) 'rec': suggestedRecordType,
        if (includeThumb && structuredData.isNotEmpty) 'data': structuredData,
        if (!includeThumb && structuredData.isNotEmpty)
          if (structuredSearchText(structuredData) case final items
              when items.isNotEmpty)
            'items': items,
        // '맞아요'로 확인한 기억 — 기기에도 저장하고 검색·앨범 AI 에도 보낸다
        if (recallKeywords.isNotEmpty) 'rk': recallKeywords,
        if (includeThumb && recallPending.isNotEmpty) 'rp': recallPending,
        if (recallPhrase.isNotEmpty) 'rq': recallPhrase,
        if (topics.isNotEmpty) 'topics': topics,
        if (subjects.isNotEmpty) 'subj': subjects,
        if (objects.isNotEmpty) 'obj': objects,
        if (visual.isNotEmpty) 'vis': visual,
        if (style.isNotEmpty) 'style': style,
      };

  /// AI 분석 결과(서버 /api/analyze 응답)로 설명만 바꾼 사진. id·날짜·위치·원본 연결은 그대로.
  PhotoItem withAnalysis(Map<String, dynamic> ai) {
    String s(String k) => (ai[k] ?? '').toString().trim();
    final data = ai['structured_data'];
    var structured = data is Map ? Map<String, dynamic>.from(data) : <String, dynamic>{};
    // 기기 저장 용량 보호 (서버도 줄이지만 한 번 더)
    if (jsonEncode(structured).length > 1600) structured = {};
    return PhotoItem(
      id: id,
      fileKey: fileKey,
      date: date,
      place: s('place'),
      food: _strList(ai['food']),
      people: s('people'),
      background: s('background'),
      weather: s('weather'),
      time: s('time'),
      caption: s('caption'),
      emoji: emoji,
      gps: gps,
      exif: exif,
      thumbDataUrl: thumbDataUrl,
      hidden: hidden,
      assetId: assetId,
      assetW: assetW,
      assetH: assetH,
      previewKey: previewKey,
      takenAtMs: takenAtMs,
      analysisVersion: (ai['analysis_version'] as num?)?.toInt() ?? 1,
      imageType: s('image_type'),
      sourcePlatform: s('source_platform'),
      semanticCategory: _strList(ai['semantic_category']),
      mainTopic: s('main_topic'),
      contentSummary: s('content_summary'),
      extractedText: _cut(s('extracted_text'), 600),
      inferredPurpose: s('inferred_purpose'),
      searchKeywords: _strList(ai['search_keywords']),
      suggestedRecordType: s('suggested_record_type'),
      structuredData: structured,
      recallKeywords: recallKeywords,
      recallPending: recallPending,
      recallPhrase: recallPhrase,
      topics: _strList(ai['topics']),
      subjects: _strList(ai['subjects']),
      objects: _strList(ai['objects']),
      visual: _strList(ai['visual']),
      style: _strList(ai['style']),
    );
  }

  factory PhotoItem.fromJson(Map<String, dynamic> j) {
    final rawFood = j['food'];
    final foodList = rawFood is List
        ? rawFood.map((e) => e.toString()).toList()
        : (rawFood is String && rawFood.isNotEmpty ? [rawFood] : <String>[]);
    final rawGps = j['gps'];
    List<double>? gpsList;
    if (rawGps is List && rawGps.length >= 2) {
      gpsList = [
        (rawGps[0] as num).toDouble(),
        (rawGps[1] as num).toDouble(),
      ];
    }
    return PhotoItem(
      id: (j['id'] as num).toInt(),
      fileKey: j['key'] as String?,
      date: (j['date'] ?? '').toString(),
      place: (j['place'] ?? '알 수 없음').toString(),
      food: foodList,
      people: (j['people'] ?? '').toString(),
      background: (j['background'] ?? '').toString(),
      weather: (j['weather'] ?? '알 수 없음').toString(),
      time: (j['time'] ?? '알 수 없음').toString(),
      caption: (j['caption'] ?? '').toString(),
      emoji: (j['e'] ?? '🖼️').toString(),
      gps: gpsList,
      exif: j['exif'] == true,
      thumbDataUrl: j['thumb'] as String?,
      hidden: j['hidden'] == true,
      assetId: j['asset'] as String?,
      assetW: (j['aw'] as num?)?.toInt(),
      assetH: (j['ah'] as num?)?.toInt(),
      previewKey: j['pv'] as String?,
      takenAtMs: (j['ts'] as num?)?.toInt(),
      analysisVersion: (j['v'] as num?)?.toInt() ?? 1,
      imageType: (j['type'] ?? '').toString(),
      sourcePlatform: (j['src'] ?? '').toString(),
      semanticCategory: _strList(j['cat']),
      mainTopic: (j['topic'] ?? '').toString(),
      contentSummary: (j['summary'] ?? '').toString(),
      extractedText: (j['text'] ?? '').toString(),
      inferredPurpose: (j['purpose'] ?? '').toString(),
      searchKeywords: _strList(j['kw']),
      suggestedRecordType: (j['rec'] ?? '').toString(),
      structuredData: j['data'] is Map ? Map<String, dynamic>.from(j['data'] as Map) : const {},
      recallKeywords: _strList(j['rk']),
      recallPending: _strList(j['rp']),
      recallPhrase: (j['rq'] ?? '').toString(),
      topics: _strList(j['topics']),
      subjects: _strList(j['subj']),
      objects: _strList(j['obj']),
      visual: _strList(j['vis']),
      style: _strList(j['style']),
    );
  }
}

/// 글자가 많은 정보성 이미지 유형 (서버 TEXT_DENSE 와 같음)
const kTextDenseTypes = {
  'screenshot', 'document', 'shopping_list', 'recipe', 'certificate', 'receipt',
  'health_report', 'ticket', 'menu', 'chat', 'note',
};

/// 이미지 유형 한국어 이름
String imageTypeLabel(String t) => const {
      'photo': '사진',
      'screenshot': '스크린샷',
      'document': '문서',
      'shopping_list': '쇼핑 리스트',
      'recipe': '레시피',
      'certificate': '인증서·자격증',
      'receipt': '영수증',
      'health_report': '건강검진표',
      'ticket': '티켓',
      'menu': '메뉴판',
      'chat': '대화 캡처',
      'note': '메모',
      'artwork': '그림·작품',
    }[t] ??
    (t.isEmpty ? '' : t);

/// structured_data 의 핵심 항목을 '키: 값' 줄로 (사진 정보 카드 미리보기, 최대 [max]줄)
List<String> structuredPreview(Map<String, dynamic> m, {int max = 5}) {
  String fmt(Object? v) {
    if (v is List) {
      final items = v.take(3).map((e) {
        if (e is Map) {
          return e.values.where((x) => x is String || x is num).take(2).join(' ');
        }
        return '$e';
      }).where((x) => x.trim().isNotEmpty);
      final more = v.length > 3 ? ' 외 ${v.length - 3}개' : '';
      return items.join(', ') + more;
    }
    if (v is Map) {
      return v.entries.take(3).map((e) => '${e.key} ${fmt(e.value)}').join(', ');
    }
    return v == null ? '' : '$v';
  }

  final out = <String>[];
  for (final e in m.entries) {
    if (out.length >= max) break;
    final t = fmt(e.value).trim();
    if (t.isNotEmpty) out.add('${e.key}: $t');
  }
  return out;
}

/// structured_data 를 검색·앨범 AI 에 보낼 짧은 문자열로 평탄화 (제품명·항목·수치 등)
String structuredSearchText(Map<String, dynamic> m, {int max = 260}) {
  final parts = <String>[];
  final seen = <String>{};
  void collect(Object? v) {
    if (v == null) return;
    if (v is List) {
      for (final x in v) {
        collect(x);
      }
      return;
    }
    if (v is Map) {
      for (final x in v.values) {
        collect(x);
      }
      return;
    }
    final t = '$v'.trim();
    if (t.isNotEmpty && seen.add(t)) parts.add(t);
  }

  collect(m);
  return _cut(parts.join(', '), max);
}

/// structured_data 를 '기록으로 남기기'의 개별 항목 줄 목록으로 변환
List<String> structuredRecordLines(Map<String, dynamic> m, {int max = 20}) {
  final out = <String>[];
  void addLine(String s) {
    final t = s.trim();
    if (t.isNotEmpty && !out.contains(t) && out.length < max) out.add(t);
  }

  for (final e in m.entries) {
    if (out.length >= max) break;
    final v = e.value;
    if (v is List) {
      for (final item in v) {
        if (out.length >= max) break;
        if (item is Map) {
          final vals = item.values
              .where((x) => x is String || x is num)
              .map((x) => '$x'.trim())
              .where((x) => x.isNotEmpty)
              .toList();
          if (vals.length >= 2) {
            addLine('${vals.first} — ${vals.skip(1).join(' · ')}');
          } else if (vals.isNotEmpty) {
            addLine(vals.first);
          }
        } else if (item != null) {
          addLine('$item');
        }
      }
    } else if (v is Map) {
      for (final sub in v.entries) {
        if (out.length >= max) break;
        final t = '${sub.value ?? ''}'.trim();
        if (t.isNotEmpty) addLine('${sub.key}: $t');
      }
    } else if (v != null) {
      final t = '$v'.trim();
      if (t.isNotEmpty) addLine('${e.key}: $t');
    }
  }
  return out;
}

List<String> _strList(Object? v) => v is List
    ? v.map((e) => '$e'.trim()).where((e) => e.isNotEmpty).toList()
    : (v is String && v.trim().isNotEmpty ? [v.trim()] : const <String>[]);

String _cut(String s, int n) => s.length > n ? s.substring(0, n) : s;

class SearchRankedItem {
  SearchRankedItem({
    required this.id,
    required this.score,
    required this.matched,
    required this.missing,
  });

  final int id;
  final int score;
  final List<String> matched;
  final List<String> missing;

  Map<String, dynamic> toJson() => {
        'id': id,
        'score': score,
        'matched': matched,
        'missing': missing,
      };

  factory SearchRankedItem.fromJson(Map<String, dynamic> j) => SearchRankedItem(
        id: (j['id'] as num).toInt(),
        score: (j['score'] as num?)?.toInt() ?? 0,
        matched: (j['matched'] as List?)?.map((e) => e.toString()).toList() ??
            const [],
        missing: (j['missing'] as List?)?.map((e) => e.toString()).toList() ??
            const [],
      );
}

class SearchQuestion {
  SearchQuestion({required this.text, required this.options});

  final String text;
  final List<String> options;

  Map<String, dynamic> toJson() => {'text': text, 'options': options};

  factory SearchQuestion.fromJson(Map<String, dynamic> j) => SearchQuestion(
        text: (j['text'] ?? '').toString(),
        options: (j['options'] as List?)?.map((e) => e.toString()).toList() ??
            const [],
      );
}



/// 사진 정보에서 '감지 안 됨'을 뜻하는 조각인지 (예: '알 수 없음', '특정 복장 없음', '인원수 확인 불가', '0명')
bool isUnknownInfo(String x) => RegExp(
      r'(알\s*수\s*없|없음|없다|모름|불명|미상|확인\s*(불가|안\s*됨|되지\s*않)|보이지\s*않|해당\s*없|^0\s*명$|^n/?a$|^unknown|^none$|^null$|^-$)',
      caseSensitive: false,
    ).hasMatch(x.trim());
