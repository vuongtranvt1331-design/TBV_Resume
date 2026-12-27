// Entirely fictional. Never persisted or combined with a published report.
function assessment(skill, label, score, max, extra = {}) {
  return {
    skill, label, group: '', level: 'Cơ bản', support: 'independent', status: 'graded',
    score, max, observation: '', correction: '', followUp: '', evidence: '', ...extra
  };
}

// The class follows the same lesson plan, with different results and follow-up tasks.
const profiles = [
  {
    id: 'sample-1', name: 'Minh An', goal: 'IELTS 5.5',
    listening: [6, 7, 5, 7, 8, 9], reading: [4, 6, null, 5, 6, 7],
    words: 12, review: 'Con nhớ 12/15 từ về chuyến đi. Cần ôn thêm fare, departure và luggage.',
    comment: 'Con đã tự phân biệt được 13 và 30 trong hai bài mới. Khi đọc lịch trình, con còn bỏ sót giờ khởi hành.',
    readingNote: 'Con bỏ sót mốc giờ khởi hành.',
    homework: 'Làm phiếu Nghe số 7 và gạch chân giờ khởi hành trong bài Đọc.',
    next: 'Thầy sẽ hướng dẫn con dò mốc thời gian trong lịch trình.'
  },
  {
    id: 'sample-2', name: 'Gia Hân', goal: 'IELTS 6.0',
    listening: [5, 6, 6, 8, 8, 9], reading: [5, 5, null, 7, 6, 7],
    words: 14, review: 'Con nhớ 14/15 từ. Con còn nhầm arrival với departure.',
    comment: 'Con đã tự ghi đúng số khách và giá vé. Ở câu cuối, con dùng giờ đến để trả lời câu hỏi về giờ đi.',
    readingNote: 'Con tìm đúng dòng nhưng đọc nhầm cột giờ đến.',
    homework: 'Chọn hai chuyến tàu trong lịch mẫu. Viết giờ đi và giờ đến của từng chuyến bằng tiếng Anh.',
    next: 'Thầy sẽ cùng con kiểm tra hai cột giờ trước khi luyện đọc bảng chuyến bay.'
  },
  {
    id: 'sample-3', name: 'Bảo Lâm', goal: 'IELTS 5.5',
    listening: [4, 5, 4, 6, 7, 8], reading: [3, 4, null, 4, 6, 6],
    words: 10, review: 'Con nhớ 10/15 từ. Thầy và con đã ghép platform, ticket và luggage với hình minh họa.',
    comment: 'Con đã nghe đúng 13 và 30 ngay lần đầu. Khi đọc, con còn đoán hai câu về thời gian dù bài không nêu đủ thông tin.',
    readingNote: 'Con cần tìm bằng chứng trong bài trước khi chọn đúng hoặc sai.',
    homework: 'Làm lại câu 3 và 6 trên phiếu Đọc. Gạch chân câu làm căn cứ hoặc ghi “Not Given” nếu thiếu dữ kiện.',
    next: 'Thầy sẽ cùng con phân biệt thông tin sai với thông tin không có trong bài.'
  }
];

const listening = [
  ['11-13', 'Đăng ký thư viện', 'Con nghe được tên nhưng còn bỏ sót số phòng.'],
  ['11-20', 'Đặt phòng khách sạn', 'Con đã biết dự đoán chỗ trống cần điền số hay tên.'],
  ['11-27', 'Đăng ký lớp bơi', 'Con nhầm thirteen (13) với thirty (30) khi nghe số người trong lớp.'],
  ['12-04', 'Thuê xe đạp', 'Con bắt được từ khóa trước mỗi khoản phí.'],
  ['12-11', 'Đặt vé tham quan', 'Con tự nghe đúng nhóm số trong bài mới về giá vé.'],
  ['12-18', 'Đăng ký chuyến đi', 'Con tự điền đúng các số trong bài mới, kể cả cặp 13 và 30.']
];

const production = [
  ['11-11', 'Tả một địa điểm', 'speaking', 'Phát âm', 5, 'Con nói rõ từng từ, cần ngắt câu tự nhiên hơn.'],
  ['11-18', 'Viết thư mời', 'writing', 'Bố cục lá thư', 6, 'Con đã nêu rõ mục đích của thư.'],
  ['11-25', 'Chuyến đi đáng nhớ', 'speaking', 'Triển khai ý', 6, 'Con kể được diễn biến theo thứ tự khi thầy gợi ý.'],
  ['12-02', 'So sánh phương tiện', 'writing', 'Liên kết câu', 6, 'Con đã dùng từ nối để diễn đạt ý tương phản.'],
  ['12-09', 'Giới thiệu quê hương', 'speaking', 'Phát âm', 6.5, 'Con nói rõ hơn khi nhấn vào từ chính.'],
  ['12-18', 'Miêu tả một chuyến đi', 'writing', 'Viết đoạn văn', null, 'Con đã hoàn thành bản nháp và nộp bài.']
];

// Values describe the review at the start of each session, not its new assignment.
const reviews = [
  ['not_assigned', 6, 10, 2], ['not_assigned', 8, 10, 3],
  ['partial', 7, 10, 2], ['complete', 9, 12, 3],
  ['not_submitted', 5, 10, 2], ['complete', 8, 12, 2],
  ['complete', 9, 12, 3], ['complete', 10, 12, 3],
  ['partial', 10, 12, 2], ['complete', 13, 15, 4],
  ['complete', 11, 12, 4], ['complete', null, 15, 3]
];

function session(number, day, topic, extra) {
  const [homeworkStatus, wordsLearned, wordsAssigned, focus] = reviews[number - 1];
  return {
    id: 'sample-' + number, number, date: '2026-' + day, slot: '18:00–19:30',
    attendance: 'on_time', unit: 'Unit ' + Math.ceil(number / 4), topic,
    homeworkStatus, wordsLearned, wordsAssigned, focus, focusNote: '',
    previousHomework: '', vocabulary: '', blocks: [], comment: '',
    homework: '', due: '', next: '', assessments: [], ...extra
  };
}

export function demoReport(previousId) {
  const choices = profiles.filter(profile => profile.id !== previousId);
  const student = choices[Math.floor(Math.random() * choices.length)];
  const sessions = [];
  listening.forEach(([day, topic, observation], i) => {
    const [date, title, skill, label, result, note] = production[i];
    const last = i === 5;
    sessions.push(session(2 * i + 1, date, title, {
      slot: last ? '15:00–16:30' : '18:00–19:30', attendance: i === 1 ? 'late' : 'on_time',
      previousHomework: ['', 'Con mới hoàn thành dàn ý.', 'Con chưa nộp thư mời.',
        'Con đã nộp bản ghi âm kể chuyện.', 'Con mới viết được một đoạn so sánh.',
        'Con đã nộp bản ghi âm giới thiệu quê hương.'][i],
      homework: ['Lập dàn ý và thu âm bài tả một địa điểm.', 'Viết thư mời một người bạn đi chơi.',
        'Thu âm câu chuyện về chuyến đi.', 'Viết hai đoạn so sánh các phương tiện.',
        'Thu âm phần giới thiệu quê hương.', 'Hoàn thiện đoạn văn sau khi được chữa bài.'][i],
      blocks: [{ title: 'Viết', detail: 'Lập dàn ý và viết đoạn mở đầu.' },
        { title: 'Nói', detail: 'Trình bày ý chính và trả lời câu hỏi.' }],
      comment: note,
      assessments: [assessment(skill, label, result, 9, {
        group: ['pronunciation', 'letter-structure', 'story', 'linking', 'pronunciation', 'paragraph'][i],
        status: last ? 'pending' : 'graded', support: i === 2 ? 'hint' : 'independent',
        observation: note, ...(i === 3 && {
          evidence: 'Con viết “The bus is cheap. It is slow.”',
          correction: 'Gộp hai ý tương phản thành “The bus is cheap, but it is slow.”'
        })
      })]
    }));
    sessions.push(session(2 * i + 2, day, topic, {
      blocks: [
        { title: 'Nghe', detail: 'Điền thông tin vào biểu mẫu theo đoạn hội thoại.' },
        { title: 'Đọc', detail: 'Tìm dữ kiện trong thông báo và đối chiếu với câu hỏi.' },
        ...(last ? [{ title: 'Chữa bài', detail: 'So sánh cách đọc các số đuôi -teen và -ty.' }] : [])
      ],
      previousHomework: i ? 'Đã nộp phiếu Nghe. Thầy và con đã chữa bài trong buổi này.' : '',
      ...(last && { wordsLearned: student.words, vocabulary: student.review }),
      comment: last ? student.comment : observation,
      focusNote: last ? 'Con tự kiểm tra lại câu trả lời trước khi nộp.' : '',
      homework: last ? student.homework : 'Hoàn thành phiếu Nghe số ' + (i + 2) + '.',
      due: last ? '25/12/2026 · Trước buổi Nghe – Đọc' : 'Buổi Nghe – Đọc kế tiếp',
      next: last ? student.next : '',
      assessments: [
        assessment('listening', 'Điền thông tin', student.listening[i], 10, {
          group: 'form-numbers', observation,
          ...(i === 2 && {
            evidence: 'Câu 4 · Số người trong lớp\nCon điền 30. Đáp án đúng là 13 (thirteen).',
            correction: 'Thầy hướng dẫn con nghe trọng âm và âm /n/ ở cuối thirteen, rồi đọc lại theo cặp.',
            followUp: '11/12 · Con tự nghe đúng nhóm số trong bài đặt vé.\n18/12 · Con tiếp tục tự làm đúng nhóm số ở bài đăng ký chuyến đi.'
          }),
          ...(last && { evidence: 'Con ghi đúng 13 hành khách và 30 phút chờ.', correction: 'Kiểm tra lại cách viết tên điểm đón.' })
        }),
        assessment('reading', 'Đúng, sai hay không có thông tin', student.reading[i], 8,
          i === 2 ? { status: 'missing', support: 'unknown' }
            : { group: 'true-false', observation: last ? student.readingNote : '' }),
        ...(last ? [assessment('listening', 'Ghi chú giờ khởi hành', 3, 4, {
          status: 'practice', support: 'hint', observation: 'Con cần nghe lại đoạn cuối sau khi thầy gợi ý.'
        })] : [])
      ]
    }));
  });
  return {
    format: 'space-family-v1',
    student: { id: student.id, name: student.name, course: 'IELTS Foundation', level: 'A2', goal: student.goal, totalSessions: 24, dailyWordGoal: 3 },
    sessions,
    milestones: [
      { title: 'Phân biệt các số đuôi -teen và -ty', status: 'independent', date: '2026-12-18',
        detail: 'Thầy xác nhận con tự nghe đúng nhóm số ở hai bài mới trong hai buổi khác nhau.', sessionIds: ['sample-10', 'sample-12'] },
      { title: 'Kể một chuyến đi theo trình tự', status: 'supported', date: '2026-11-25',
        detail: 'Con triển khai được câu chuyện khi thầy gợi ý bằng câu hỏi.', sessionIds: ['sample-5'] },
      { title: 'Tìm giờ khởi hành trong lịch trình', status: 'learning', date: '2026-12-18',
        detail: 'Luyện đối chiếu giờ đi và giờ đến.', sessionIds: ['sample-12'] },
      { title: 'Nghe chỉ dẫn trên bản đồ', status: 'planned', date: '', detail: 'Unit 4 · Phương hướng và địa điểm.', sessionIds: [] }
    ]
  };
}
