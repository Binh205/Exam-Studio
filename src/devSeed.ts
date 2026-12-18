import { normalizeQuestionImport, normalizeQuestions } from './engine';
import { addLibraryFile, listLibraryDocuments, saveLibraryDocument } from './library';
import type { MindMapNode } from './mindmap';
import type { AppData, Attempt, Subject } from './types';
import { createZip } from './zip';

export const DEV_SEED_SUBJECT_ID = 'dev-seed-rich-editor';
export const DEV_SEED_BULK_MARKER = 'dev-seed-extra-10';
export const DEV_SEED_PPL_SUBJECT_ID = 'dev-seed-ppl-groups';
const DEV_SEED_DB_SUBJECT_ID = 'dev-seed-database';

function buildPplGroupedSubject(now: number): Subject {
  const questions = normalizeQuestionImport({
    questions: [
      {
        type: 'group',
        id: 'ppl-grp-scope',
        topic: 'Scope & Binding',
        title: 'Bài 1: Phạm vi tĩnh, phạm vi động & Truyền tham số',
        passage: 'Cho chương trình viết bằng ngôn ngữ giả định hỗ trợ khai báo thủ tục lồng nhau (nested procedures) như bên dưới. Hãy đọc kỹ cấu trúc lồng nhau giữa main, sub1, sub2 và trả lời các câu hỏi từ 1 đến 5.',
        code: `program Main;
  var x, y: integer;

  procedure sub1(a: integer);
    var y: integer;
  begin
    x := x + a;
    y := 20;
    print(x, y);
  end;

  procedure sub2();
    var x: integer;
  begin
    x := 100;
    sub1(5);
    print(x, y);
  end;

begin
  x := 10;
  y := 2;
  sub2();
  print(x, y);
end.`,
        questions: [
          {
            id: 'ppl-g1-q1',
            difficulty: 'medium',
            question: 'Với phạm vi tĩnh (Static / Lexical Scoping) và truyền tham số theo giá trị (Call-by-Value), lệnh print(x, y) bên trong sub1 in ra cặp giá trị nào?',
            options: ['15, 20', '105, 20', '15, 2', '105, 2'],
            answer: 0,
            explanation: 'Theo Static Scoping, sub1 được khai báo trực tiếp trong Main nên biến tự do x của sub1 gắn với x của Main (10). Khi x := x + 5 thì x = 15, còn y là biến cục bộ của sub1 nên y = 20.',
          },
          {
            id: 'ppl-g1-q2',
            difficulty: 'medium',
            question: 'Với phạm vi động (Dynamic Scoping) và Call-by-Value, lệnh print(x, y) bên trong sub1 in ra cặp giá trị nào?',
            options: ['15, 20', '105, 20', '100, 20', '105, 2'],
            answer: 1,
            explanation: 'Theo Dynamic Scoping, sub1 được gọi từ sub2 nên x tham chiếu tới biến cục bộ x của sub2 (100). Phép gán x := x + 5 cập nhật x của sub2 thành 105; y là cục bộ của sub1 bằng 20.',
          },
          {
            id: 'ppl-g1-q3',
            difficulty: 'hard',
            question: 'Với Static Scoping, sau khi sub1(5) kết thúc, lệnh print(x, y) trong sub2 và lệnh print(x, y) cuối chương trình Main lần lượt in ra gì?',
            options: [
              'sub2 in (100, 2); Main in (15, 2)',
              'sub2 in (105, 2); Main in (10, 2)',
              'sub2 in (100, 20); Main in (15, 20)',
              'sub2 in (15, 2); Main in (15, 2)',
            ],
            answer: 0,
            explanation: 'Trong Static Scoping, sub1 thay đổi x toàn cục của Main thành 15, không chạm tới x cục bộ của sub2 (vẫn là 100) và y của sub1 là cục bộ nên y của Main vẫn là 2.',
          },
          {
            id: 'ppl-g1-q4',
            difficulty: 'medium',
            question: 'Khi sub1 đang thực thi (được gọi từ sub2), con trỏ liên kết tĩnh (Static Link / Access Link) trong bản ghi kích hoạt (Activation Record) của sub1 trỏ tới đâu?',
            options: [
              'Activation Record của Main',
              'Activation Record của sub2',
              'Đỉnh ngăn xếp (Stack Pointer)',
              'Heap chứa biến động',
            ],
            answer: 0,
            explanation: 'Static Link luôn trỏ tới Activation Record của đơn vị bao bọc trực tiếp về mặt cú pháp (lexical parent). Về mặt văn bản chương trình, sub1 nằm trực tiếp trong Main.',
          },
          {
            id: 'ppl-g1-q5',
            difficulty: 'easy',
            question: 'Cũng tại thời điểm sub1 đang thực thi, con trỏ liên kết động (Dynamic Link / Control Link) trong Activation Record của sub1 trỏ tới đâu?',
            options: [
              'Activation Record của sub2 (hàm gọi nó)',
              'Activation Record của Main',
              'Vùng mã lệnh (Code Segment)',
              'Con trỏ null',
            ],
            answer: 0,
            explanation: 'Dynamic Link lưu địa chỉ Activation Record của hàm đã gọi (caller) để khôi phục khung ngăn xếp khi trả về — ở đây caller của sub1 là sub2.',
          },
        ],
      },
      {
        type: 'group',
        id: 'ppl-grp-cfg',
        topic: 'Syntax & Parsing',
        title: 'Bài 2: Văn phạm phi ngữ cảnh (CFG) & Phân tích cú pháp LL(1)',
        passage: 'Xét văn phạm phi ngữ cảnh G dùng để mô tả biểu thức số học gồm phép cộng (+), phép trừ (-), phép nhân (*) và định danh (id) như sau. Hãy dựa vào văn phạm G để trả lời 5 câu hỏi bên dưới.',
        code: `E -> E + T | E - T | T
T -> T * F | F
F -> ( E ) | id`,
        questions: [
          {
            id: 'ppl-g2-q1',
            difficulty: 'easy',
            question: 'Theo văn phạm G, toán tử nào có độ ưu tiên cao hơn giữa (+) và (*)?',
            options: [
              '(*) có độ ưu tiên cao hơn (+) vì nằm sâu hơn trong cây cú pháp',
              '(+) có độ ưu tiên cao hơn (*) vì nằm ở quy tắc đầu tiên E',
              'Hai toán tử có độ ưu tiên ngang nhau',
              'Không xác định được vì văn phạm bị nhập nhằng',
            ],
            answer: 0,
            explanation: 'Quy tắc T -> T * F nằm ở mức thấp hơn E -> E + T, nên trong cây cú pháp phép nhân (*) được gom nhánh con trước phép cộng (+), tức (*) ưu tiên cao hơn.',
          },
          {
            id: 'ppl-g2-q2',
            difficulty: 'medium',
            question: 'Tính kết hợp (Associativity) của phép trừ (-) trong biểu thức id - id - id theo văn phạm G là gì?',
            options: [
              'Kết hợp trái: (id - id) - id',
              'Kết hợp phải: id - (id - id)',
              'Không kết hợp (báo lỗi cú pháp)',
              'Có thể hiểu theo cả hai cách',
            ],
            answer: 0,
            explanation: 'Quy tắc E -> E - T có đệ quy trái (left-recursive), nên cây cú pháp mọc lệch sang trái, tương ứng với (id - id) - id.',
          },
          {
            id: 'ppl-g2-q3',
            difficulty: 'medium',
            question: 'Văn phạm G hiện tại có thể đưa trực tiếp vào bộ phân tích cú pháp Top-Down LL(1) không? Vì sao?',
            options: [
              'Không, vì G chứa đệ quy trái trực tiếp ở E và T',
              'Có, vì G không nhập nhằng',
              'Không, vì G có phép nhân không giao hoán',
              'Có, chỉ cần thêm dấu ngoặc đơn ở F',
            ],
            answer: 0,
            explanation: 'Bộ phân tích Top-Down (đệ quy đi xuống / LL(1)) sẽ rơi vào vòng lặp vô hạn nếu văn phạm có đệ quy trái (E -> E + T, T -> T * F).',
          },
          {
            id: 'ppl-g2-q4',
            difficulty: 'hard',
            question: 'Sau khi khử đệ quy trái cho quy tắc E -> E + T | E - T | T, cặp quy tắc tương đương nào sau đây là đúng?',
            options: [
              "E -> T E'   và   E' -> + T E' | - T E' | ε",
              "E -> E' T   và   E' -> + T | - T | ε",
              "E -> T + E' | T - E'   và   E' -> T | ε",
              "E -> T E'   và   E' -> T + E' | T - E' | ε",
            ],
            answer: 0,
            explanation: "Áp dụng công thức chuẩn A -> Aα | Aβ | γ trở thành A -> γA' và A' -> αA' | βA' | ε ta được E -> T E' và E' -> + T E' | - T E' | ε.",
          },
          {
            id: 'ppl-g2-q5',
            difficulty: 'hard',
            question: "Trong văn phạm sau khi khử đệ quy trái (E -> T E', E' -> + T E' | - T E' | ε), tập FOLLOW(E') gồm những ký hiệu kết thúc nào?",
            options: [
              '{ ), $ }',
              '{ +, -, ε }',
              '{ (, id }',
              '{ *, ), $ }',
            ],
            answer: 0,
            explanation: "Vì E' đứng ở cuối vế phải của E -> T E', nên FOLLOW(E') = FOLLOW(E). E là ký hiệu bắt đầu (có $) và xuất hiện trong F -> ( E ) (có )), nên FOLLOW(E') = { ), $ }.",
          },
        ],
      },
      {
        type: 'group',
        id: 'ppl-grp-closure',
        topic: 'Functional & Types',
        title: 'Bài 3: Hàm bậc cao, Closure & Suy diễn kiểu',
        passage: 'Xét đoạn mã phong cách hàm (Functional / Python-like) định nghĩa hàm bậc cao make_multiplier và áp dụng lên danh sách số nguyên như bên dưới. Trả lời các câu hỏi từ 1 đến 4.',
        code: `def make_multiplier(k: int):
    offset = 1
    def apply(x: int) -> int:
        return x * k + offset
    return apply

f = make_multiplier(3)
nums = [1, 2, 3, 4]
res = list(map(f, filter(lambda n: n % 2 == 0, nums)))`,
        questions: [
          {
            id: 'ppl-g3-q1',
            difficulty: 'easy',
            question: 'Kiểu (Type Signature) chính xác của hàm make_multiplier là gì?',
            options: [
              'int -> (int -> int)',
              '(int, int) -> int',
              'int -> int',
              '(int -> int) -> int',
            ],
            answer: 0,
            explanation: 'make_multiplier nhận một tham số k kiểu int và trả về hàm apply có kiểu (int -> int), nên chữ ký kiểu là int -> (int -> int).',
          },
          {
            id: 'ppl-g3-q2',
            difficulty: 'medium',
            question: 'Trong hàm lồng nhau apply(x), những biến nào là biến tự do (free variables) được Closure bắt giữ (capture)?',
            options: [
              'k và offset',
              'Chỉ có x',
              'x, k và offset',
              'nums và res',
            ],
            answer: 0,
            explanation: 'x là tham số gắn kết (bound variable) của apply; k và offset được khai báo ở phạm vi ngoài (make_multiplier) nên là các biến tự do được Closure bắt giữ.',
          },
          {
            id: 'ppl-g3-q3',
            difficulty: 'hard',
            question: 'Vì sao runtime không thể chỉ lưu biến k và offset trong Stack Frame thông thường của make_multiplier?',
            options: [
              'Vì Stack Frame bị hủy khi make_multiplier trả về, nhưng f vẫn dùng k và offset về sau (vấn đề upward funarg)',
              'Vì kiểu int luôn bắt buộc cấp phát trên Heap trong mọi ngôn ngữ',
              'Vì map và filter chạy song song trên nhiều tiến trình khác nhau',
              'Vì Stack không thể lưu nhiều hơn 1 biến cục bộ',
            ],
            answer: 0,
            explanation: 'Đây là bài toán upward funarg: hàm trả về một closure sống lâu hơn Activation Record tạo ra nó, nên môi trường chứa biến bị capture (k, offset) phải được đưa lên Heap.',
          },
          {
            id: 'ppl-g3-q4',
            difficulty: 'easy',
            question: 'Giá trị của biến res sau khi đoạn mã thực thi xong là gì?',
            options: ['[7, 13]', '[4, 7, 10, 13]', '[6, 12]', '[2, 4]'],
            answer: 0,
            explanation: 'filter giữ các số chẵn là [2, 4]; sau đó map(f, ...) tính f(2) = 2*3 + 1 = 7 và f(4) = 4*3 + 1 = 13 → [7, 13].',
          },
        ],
      },
      {
        id: 'ppl-single-lexer',
        topic: 'Syntax & Parsing',
        difficulty: 'easy',
        question: '(Câu lẻ) Trong quy trình biên dịch, nhiệm vụ chính của bộ phân tích từ vựng (Lexer / Scanner) là gì?',
        options: [
          'Chuyển chuỗi ký tự mã nguồn thành luồng các token (từ tố) và loại bỏ khoảng trắng/chú thích',
          'Kiểm tra tương thích kiểu dữ liệu giữa vế trái và vế phải phép gán',
          'Tối ưu hóa vòng lặp và cấp phát thanh ghi CPU',
          'Sinh mã hợp ngữ trực tiếp từ văn phạm phi ngữ cảnh',
        ],
        answer: 0,
        explanation: 'Lexer hoạt động dựa trên biểu thức chính quy / otomat hữu hạn (DFA) để gom ký tự thành token gửi cho Parser.',
      },
      {
        id: 'ppl-single-gc',
        topic: 'Runtime & Memory',
        difficulty: 'medium',
        question: '(Câu lẻ) Nhược điểm cố hữu của kỹ thuật thu gom rác đếm tham chiếu (Reference Counting) thuần túy là gì?',
        options: [
          'Không tự giải phóng được các chu trình tham chiếu vòng (reference cycles)',
          'Phải dừng toàn bộ chương trình (Stop-the-world) sau mỗi lần cấp phát',
          'Không thể biết khi nào bộ nhớ hết tham chiếu ngay lập tức',
          'Chỉ hoạt động được với ngôn ngữ biên dịch tĩnh sang mã máy',
        ],
        answer: 0,
        explanation: 'Nếu đối tượng A trỏ tới B và B trỏ ngược tới A, bộ đếm tham chiếu của cả hai luôn ≥ 1 dù không còn gốc nào trỏ tới chúng.',
      },
    ],
  });

  return {
    id: DEV_SEED_PPL_SUBJECT_ID,
    name: 'Nguyên lý Ngôn ngữ Lập trình (PPL)',
    updatedAt: now + 1000,
    createdAt: now - 3 * 24 * 60 * 60 * 1000,
    questions,
  };
}

const EXTRA_SUBJECT_SPECS: Array<{ id: string; name: string; topics: string[] }> = [
  { id: 'dev-seed-extra-1', name: 'Mạng máy tính', topics: ['Mô hình OSI', 'TCP/IP', 'Định tuyến', 'DNS & HTTP'] },
  { id: 'dev-seed-extra-2', name: 'Hệ điều hành', topics: ['Tiến trình & Luồng', 'Lập lịch CPU', 'Quản lý bộ nhớ', 'Hệ thống tệp'] },
  { id: 'dev-seed-extra-3', name: 'Cấu trúc dữ liệu & Giải thuật', topics: ['Danh sách & Ngăn xếp', 'Cây nhị phân', 'Đồ thị', 'Sắp xếp & Tìm kiếm'] },
  { id: 'dev-seed-extra-4', name: 'Kỹ thuật phần mềm', topics: ['Mô hình Agile', 'Phân tích yêu cầu', 'Thiết kế kiến trúc', 'Kiểm thử phần mềm'] },
  { id: 'dev-seed-extra-5', name: 'Trí tuệ nhân tạo', topics: ['Tìm kiếm Heuristic', 'Học có giám sát', 'Mạng nơ-ron', 'Xử lý ngôn ngữ tự nhiên'] },
  { id: 'dev-seed-extra-6', name: 'An toàn thông tin', topics: ['Mã hóa đối xứng', 'Mã hóa bất đối xứng', 'Xác thực & Chữ ký số', 'Bảo mật Web'] },
  { id: 'dev-seed-extra-7', name: 'Kiến trúc máy tính', topics: ['Biểu diễn số', 'Tập lệnh MIPS/RISC-V', 'Pipeline', 'Bộ nhớ Cache'] },
  { id: 'dev-seed-extra-8', name: 'Xác suất thống kê', topics: ['Biến ngẫu nhiên', 'Phân phối chuẩn', 'Ước lượng tham số', 'Kiểm định giả thuyết'] },
  { id: 'dev-seed-extra-9', name: 'Giải tích ứng dụng', topics: ['Giới hạn & Liên tục', 'Đạo hàm riêng', 'Tích phân bội', 'Chuỗi số'] },
  { id: DEV_SEED_BULK_MARKER, name: 'Tiếng Anh chuyên ngành CNTT', topics: ['Vocabulary', 'Reading Comprehension', 'Technical Writing', 'System Terms'] },
];

function generateExtraSubjects(now: number, day: number): Subject[] {
  const diffs = ['easy', 'medium', 'hard'] as const;
  return EXTRA_SUBJECT_SPECS.map((spec, sIdx) => {
    const questions = normalizeQuestions(
      spec.topics.flatMap((topic, tIdx) => [0, 1].map(qIdx => {
        const num = tIdx * 2 + qIdx + 1;
        const difficulty = diffs[(sIdx + tIdx + qIdx) % 3];
        return {
          id: `${spec.id}-q${num}`,
          topic,
          difficulty,
          question: `[${spec.name}] Câu hỏi mẫu số ${num} về chủ đề "${topic}": Khái niệm nào sau đây mô tả chính xác nhất đặc điểm cốt lõi của ${topic}?`,
          options: [
            `Đáp án chuẩn về nguyên lý và ứng dụng của ${topic}`,
            `Phát biểu chưa đầy đủ về phạm vi của ${topic}`,
            `Nhầm lẫn với khái niệm thuộc chủ đề khác`,
            `Không áp dụng trong thực tế của ${spec.name}`,
          ],
          answer: 0,
          explanation: `Giải thích mẫu cho câu ${num} thuộc chủ đề ${topic} (${spec.name}).`,
        };
      })),
    );
    return {
      id: spec.id,
      name: spec.name,
      updatedAt: now - (sIdx + 2) * day,
      createdAt: now - (sIdx + 10) * day,
      questions,
    };
  });
}

export function buildDevSeedData(): { subjects: Subject[]; history: Attempt[]; presets: NonNullable<AppData['preferences']>['examPresets'] } {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;

  const richQuestions = normalizeQuestions([
    {
      id: 'demo-rich-format',
      topic: 'Định dạng chữ & Màu sắc',
      difficulty: 'easy',
      contentVersion: 2,
      question: '<p>Kiểm tra <strong>in đậm</strong>, <em>in nghiêng</em>, <u>gạch chân</u>, <s>gạch ngang</s>, <span style="color:#dc2626">chữ màu đỏ</span> và <mark style="background-color:#fef08a">tô nền vàng</mark>.</p>',
      options: [
        '<p>Hiển thị đầy đủ <strong>định dạng</strong> và <span style="color:#16a34a">màu sắc</span></p>',
        '<p>Bị mất định dạng HTML</p>',
        '<p>Chỉ hiển thị chữ thường</p>',
        '<p>Lỗi khi xem trước</p>',
      ],
      answer: 0,
      explanation: '<p>Tất cả định dạng trong <strong>Câu hỏi</strong>, <em>Đáp án</em> và <u>Giải thích</u> đều được giữ nguyên khi lưu và xuất JSON.</p>',
    },
    {
      id: 'demo-code-block',
      topic: 'Khối code & Con trỏ',
      difficulty: 'medium',
      contentVersion: 2,
      question: '<p>Đoạn mã C++ sau sử dụng con trỏ <code>int *p</code> sẽ in ra giá trị nào?</p><pre><code>int a = 10;\nint *p = &amp;a;\n*p += 5;\ncout &lt;&lt; a;</code></pre>',
      options: [
        '<p><code>10</code></p>',
        '<p><code>15</code></p>',
        '<p><code>5</code></p>',
        '<p>Lỗi biên dịch</p>',
      ],
      answer: 1,
      explanation: '<p>Vì <code>p</code> trỏ trực tiếp tới địa chỉ của <code>a</code> nên <code>*p += 5</code> làm <code>a</code> tăng từ 10 lên <strong>15</strong>.</p>',
    },
    {
      id: 'demo-math-symbols',
      topic: 'Công thức toán học',
      difficulty: 'medium',
      contentVersion: 2,
      question: '<p>Cho phương trình bậc hai \\(ax^{2} + bx + c = 0\\) với \\(\\Delta = b^{2} - 4ac \\ge 0\\). Nghiệm của phương trình là:</p>',
      options: [
        '<p>\\(\\frac{-b \\pm \\sqrt{\\Delta}}{2a}\\)</p>',
        '<p>\\(\\frac{b \\pm \\sqrt{\\Delta}}{2a}\\)</p>',
        '<p>\\(\\frac{-b \\pm \\Delta}{2a}\\)</p>',
        '<p>\\(-\\frac{b}{a}\\)</p>',
      ],
      answer: 0,
      explanation: '<p>Công thức nghiệm chuẩn với điều kiện \\(\\Delta \\ge 0\\) và \\(a \\ne 0\\).</p>',
    },
    {
      id: 'demo-list-sub-sup',
      topic: 'Danh sách & Chỉ số',
      difficulty: 'easy',
      contentVersion: 2,
      question: '<p>Các phát biểu nào đúng về nước (H<sub>2</sub>O) và công thức E = mc<sup>2</sup>?</p><ul><li>H<sub>2</sub>O gồm 2 nguyên tử Hydro và 1 nguyên tử Oxy</li><li>E = mc<sup>2</sup> là phương trình tương đương khối lượng – năng lượng</li></ul>',
      options: [
        '<p>Cả hai phát biểu đều đúng</p>',
        '<p>Chỉ phát biểu 1 đúng</p>',
        '<p>Chỉ phát biểu 2 đúng</p>',
        '<p>Cả hai đều sai</p>',
      ],
      answer: 0,
      explanation: '<p>Kiểm tra hiển thị <strong>danh sách chấm</strong>, chỉ số dưới <code>sub</code> và số mũ <code>sup</code>.</p>',
    },
    {
      id: 'demo-dynamic-var',
      topic: 'Câu hỏi động',
      difficulty: 'hard',
      question: 'Với a = {{a}} và b = {{b}}, giá trị của a × b + 2 bằng bao nhiêu?',
      options: ['{{ans}}', '{{ans + 2}}', '{{ans - 1}}', '{{a + b}}'],
      answer: 0,
      explanation: 'Thay số: {{a}} × {{b}} + 2 = {{ans}}.',
      dynamic: { vars: ['a = randInt(3, 9)', 'b = randInt(2, 6)', 'ans = a * b + 2'] },
    },
    {
      id: 'demo-legacy-compat',
      topic: 'Tương thích đề cũ',
      difficulty: 'hard',
      contentVersion: 1,
      question: 'Câu hỏi định dạng cũ (contentVersion 1) có nhúng code:\n[[code1]]',
      options: ['Vẫn hiển thị bình thường', 'Bị mất đoạn code', 'Không nạp được', 'Lỗi ký tự < và >'],
      answer: 0,
      codeBlocks: { code1: 'for (int i = 0; i < 3; i++) {\n  console.log(i);\n}' },
      explanation: 'Khi bấm Sửa câu hỏi này, code cũ sẽ tự động gộp vào trình soạn thảo mới.',
    },
    {
      id: 'demo-code-block-v1-dup',
      topic: 'Khối code & Con trỏ',
      difficulty: 'medium',
      contentVersion: 1,
      question: 'Đoạn mã C++ sau sử dụng con trỏ int *p sẽ in ra giá trị nào?\n[code1]',
      options: ['15', '10', '5', 'Lỗi biên dịch'],
      answer: 0,
      codeBlocks: { code1: 'int a = 10;\nint *p = &a;\n*p += 5;\ncout << a;' },
      explanation: 'Bản cũ (v1) trùng nội dung với câu Rich HTML (v2) để test hộp thoại So sánh & Xóa câu trùng.',
    },
  ]);

  const dbQuestions = normalizeQuestions([
    {
      id: 'demo-db-1',
      topic: 'SQL cơ bản',
      difficulty: 'easy',
      contentVersion: 2,
      question: '<p>Mệnh đề nào dùng để <strong>lọc nhóm</strong> sau khi dùng <code>GROUP BY</code> trong SQL?</p>',
      options: ['<p><code>HAVING</code></p>', '<p><code>WHERE</code></p>', '<p><code>ORDER BY</code></p>', '<p><code>DISTINCT</code></p>'],
      answer: 0,
      explanation: '<p><code>WHERE</code> lọc từng dòng trước khi gom nhóm; <code>HAVING</code> lọc sau khi <code>GROUP BY</code>.</p>',
    },
    {
      id: 'demo-db-2',
      topic: 'Chuẩn hóa',
      difficulty: 'medium',
      contentVersion: 2,
      question: '<p>Dạng chuẩn <strong>3NF</strong> yêu cầu bảng đã đạt 2NF và không có phụ thuộc nào sau đây?</p>',
      options: ['<p>Phụ thuộc bắc cầu (Transitive dependency)</p>', '<p>Khóa ngoại (Foreign key)</p>', '<p>Khóa phức hợp</p>', '<p>Giá trị NULL</p>'],
      answer: 0,
      explanation: '<p>3NF loại bỏ phụ thuộc bắc cầu giữa các thuộc tính không khóa.</p>',
    },
    {
      id: 'demo-db-3',
      topic: 'Indexing',
      difficulty: 'hard',
      contentVersion: 2,
      question: '<p>Cấu trúc dữ liệu phổ biến nhất cho <strong>Index</strong> trong SQLite / PostgreSQL là gì?</p>',
      options: ['<p>B-Tree / B+Tree</p>', '<p>Linked List</p>', '<p>Stack</p>', '<p>Queue</p>'],
      answer: 0,
      explanation: '<p>B-Tree hỗ trợ tìm kiếm, chèn, xóa và truy vấn khoảng (range query) với độ phức tạp O(log n).</p>',
    },
    {
      id: 'demo-db-4',
      topic: 'SQL cơ bản',
      difficulty: 'easy',
      contentVersion: 2,
      question: '<p>Lệnh <code>INNER JOIN</code> trả về tập kết quả nào?</p>',
      options: [
        '<p>Chỉ các bản ghi khớp ở cả hai bảng</p>',
        '<p>Tất cả bản ghi ở bảng trái</p>',
        '<p>Tất cả bản ghi ở bảng phải</p>',
        '<p>Tích Descartes của hai bảng</p>',
      ],
      answer: 0,
      explanation: '<p><code>INNER JOIN</code> giữ lại các dòng thỏa điều kiện nối ở cả hai bảng.</p>',
    },
  ]);

  const subjects: Subject[] = [
    buildPplGroupedSubject(now),
    {
      id: DEV_SEED_SUBJECT_ID,
      name: 'Demo · Editor & C++',
      updatedAt: now,
      createdAt: now - 5 * day,
      questions: richQuestions,
    },
    {
      id: DEV_SEED_DB_SUBJECT_ID,
      name: 'Demo · Cơ sở dữ liệu',
      updatedAt: now - day,
      createdAt: now - 7 * day,
      questions: dbQuestions,
    },
    ...generateExtraSubjects(now, day),
  ];

  const history: Attempt[] = [
    {
      id: 'dev-attempt-1',
      subject: 'Demo · Editor & C++',
      subjectId: DEV_SEED_SUBJECT_ID,
      mode: 'exam',
      startedAt: now - 3 * day,
      deadline: now - 3 * day + 30 * 60000,
      submittedAt: now - 3 * day + 14 * 60000,
      questions: richQuestions.slice(0, 4),
      answers: [0, 0, 0, null], // 2 đúng, 1 sai, 1 bỏ trống -> test được "Luyện lại câu sai"
      flags: [false, true, false, false],
      current: 0,
    },
    {
      id: 'dev-attempt-2',
      subject: 'Demo · Editor & C++',
      subjectId: DEV_SEED_SUBJECT_ID,
      mode: 'exam',
      startedAt: now - day,
      deadline: now - day + 30 * 60000,
      submittedAt: now - day + 11 * 60000,
      questions: richQuestions.slice(0, 4),
      answers: [0, 1, 0, 0], // 4/4 đúng -> biểu đồ điểm đi lên
      flags: [false, false, false, false],
      current: 0,
    },
    {
      id: 'dev-attempt-3',
      subject: 'Demo · Cơ sở dữ liệu',
      subjectId: DEV_SEED_DB_SUBJECT_ID,
      mode: 'practice',
      startedAt: now - 2 * day,
      deadline: null,
      submittedAt: now - 2 * day + 8 * 60000,
      questions: dbQuestions,
      answers: [0, 1, 0, 0], // 3/4 đúng
      flags: [false, false, false, false],
      current: 0,
    },
  ];

  const presets: NonNullable<AppData['preferences']>['examPresets'] = [
    {
      id: 'dev-preset-ppl-full',
      subjectId: DEV_SEED_PPL_SUBJECT_ID,
      name: 'Đề PPL đầy đủ 16 câu (3 nhóm đề lớn + 2 câu lẻ)',
      settings: {
        count: 16,
        duration: 30,
        mode: 'practice',
        shuffleQuestions: true,
        shuffleOptions: true,
        advanced: false,
        rules: [{ topic: '*', difficulty: '*', count: 16 }],
      },
    },
    {
      id: 'dev-preset-1',
      subjectId: DEV_SEED_SUBJECT_ID,
      name: 'Đề nhanh 4 câu (15 phút)',
      settings: {
        count: 4,
        duration: 15,
        mode: 'exam',
        shuffleQuestions: true,
        shuffleOptions: true,
        advanced: false,
        rules: [{ topic: '*', difficulty: '*', count: 4 }],
      },
    },
  ];

  return { subjects, history, presets };
}

// Valid minimal 1-page PDF for local testing
const SAMPLE_PDF_BYTES = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length 76 >> stream
BT /F1 20 Tf 72 700 Td (Exam Studio - Tai lieu PDF mau (C++ & Con tro)) Tj ET
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000241 00000 n 
0000000368 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
438
%%EOF`;

const SAMPLE_CPP_MINDMAP: MindMapNode = {
  title: 'Con trỏ & Bộ nhớ C++',
  summary: 'Tổng quan cách quản lý địa chỉ ô nhớ, con trỏ và cấp phát động trong C++.',
  children: [
    {
      title: '1. Con trỏ cơ bản',
      summary: 'Con trỏ là biến lưu địa chỉ của một biến khác trong bộ nhớ.',
      children: [
        { title: 'Toán tử & (Address-of)', summary: 'Lấy địa chỉ ô nhớ của biến, ví dụ: int *p = &a;' },
        { title: 'Toán tử * (Dereference)', summary: 'Truy cập hoặc thay đổi giá trị tại địa chỉ mà con trỏ trỏ tới (*p += 5).' },
        { title: 'nullptr', summary: 'Giá trị con trỏ rỗng an toàn từ C++11, tránh truy cập vùng nhớ rác.' },
      ],
    },
    {
      title: '2. Stack vs Heap',
      summary: 'Hai vùng nhớ quan trọng khi chương trình C++ thực thi.',
      children: [
        { title: 'Bộ nhớ Stack', summary: 'Tự động cấp phát và giải phóng theo scope hàm, tốc độ rất nhanh.' },
        { title: 'Bộ nhớ Heap', summary: 'Cấp phát động bằng new/new[], tồn tại cho đến khi gọi delete/delete[].' },
      ],
    },
    {
      title: '3. Cấp phát động & Lỗi hay gặp',
      summary: 'Các quy tắc tránh rò rỉ bộ nhớ (Memory Leak) và con trỏ treo (Dangling Pointer).',
      children: [
        { title: 'Cặp new / delete', summary: 'Dùng cho một đối tượng đơn lẻ (new int → delete p).' },
        { title: 'Cặp new[] / delete[]', summary: 'Bắt buộc dùng delete[] khi giải phóng mảng động.' },
        { title: 'Dangling Pointer', summary: 'Gán p = nullptr ngay sau khi delete để tránh giải phóng 2 lần.' },
      ],
    },
  ],
};

const SAMPLE_SQL_MINDMAP: MindMapNode = {
  title: 'SQL & Chuẩn hóa CSDL',
  summary: 'Tóm tắt trọng tâm truy vấn SQL, chuẩn hóa 3NF và tối ưu bằng Index.',
  children: [
    {
      title: '1. Truy vấn SQL',
      summary: 'Thứ tự thực thi: FROM → WHERE → GROUP BY → HAVING → SELECT → ORDER BY.',
      children: [
        { title: 'WHERE vs HAVING', summary: 'WHERE lọc từng dòng trước khi gom nhóm; HAVING lọc sau khi GROUP BY.' },
        { title: 'INNER / LEFT JOIN', summary: 'INNER JOIN lấy phần giao; LEFT JOIN giữ toàn bộ bản ghi bảng trái.' },
      ],
    },
    {
      title: '2. Chuẩn hóa 1NF → 3NF',
      summary: 'Giảm dư thừa dữ liệu và tránh dị thường cập nhật.',
      children: [
        { title: '1NF', summary: 'Mỗi ô chỉ chứa giá trị nguyên tố (atomic), không lặp nhóm.' },
        { title: '2NF', summary: 'Đạt 1NF và không có phụ thuộc hàm bộ phận vào khóa phức hợp.' },
        { title: '3NF', summary: 'Đạt 2NF và loại bỏ phụ thuộc bắc cầu giữa các thuộc tính không khóa.' },
      ],
    },
    {
      title: '3. Indexing (B-Tree)',
      summary: 'Tăng tốc truy vấn tìm kiếm và range query với độ phức tạp O(log n).',
      children: [
        { title: 'B-Tree / B+Tree', summary: 'Cấu trúc mặc định của SQLite và PostgreSQL cho cả = và BETWEEN.' },
      ],
    },
  ],
};

const SAMPLE_DEEP_10_MINDMAP: MindMapNode = {
  title: 'Kiến trúc Hệ thống (Cây 10 cấp)',
  summary: 'Test case sơ đồ cây độ cao 10 cấp để kiểm tra hiệu ứng mở rộng, thu gọn và kéo/zoom mượt mà.',
  children: [
    {
      title: 'Cấp 1 · Tầng Ứng dụng',
      summary: 'Giao tiếp giữa người dùng và dịch vụ qua HTTP/HTTPS, WebSocket, gRPC.',
      children: [
        {
          title: 'Cấp 2 · Giao thức HTTP',
          summary: 'Giao thức truyền siêu văn bản cho Web và REST API.',
          children: [
            {
              title: 'Cấp 3 · HTTP/2 & HTTP/3',
              summary: 'Hỗ trợ multiplexing, nén header HPACK/QPACK và giảm độ trễ.',
              children: [
                {
                  title: 'Cấp 4 · Bảo mật TLS 1.3',
                  summary: 'Mã hóa đường truyền chỉ với 1-RTT handshake.',
                  children: [
                    {
                      title: 'Cấp 5 · Trao đổi khóa ECDHE',
                      summary: 'Đảm bảo Forward Secrecy cho từng phiên kết nối.',
                      children: [
                        {
                          title: 'Cấp 6 · Chứng chỉ X.509',
                          summary: 'Xác thực danh tính máy chủ qua chuỗi tin cậy CA.',
                          children: [
                            {
                              title: 'Cấp 7 · Kiểm tra OCSP',
                              summary: 'Xác minh chứng chỉ chưa bị thu hồi theo thời gian thực.',
                              children: [
                                {
                                  title: 'Cấp 8 · Mã hóa đối xứng AES-GCM',
                                  summary: 'Mã hóa dữ liệu ứng dụng tốc độ cao kèm thẻ xác thực.',
                                  children: [
                                    {
                                      title: 'Cấp 9 · Khung dữ liệu Frame',
                                      summary: 'Chia nhỏ payload thành các frame có Stream ID.',
                                      children: [
                                        { title: 'Cấp 10 · Gói tin cuối (Leaf A)', summary: 'Nút lá ở độ sâu 10 — hoàn tất luồng mã hóa.' },
                                        { title: 'Cấp 10 · Kiểm tra toàn vẹn (Leaf B)', summary: 'Nút lá ở độ sâu 10 — xác thực tag GCM.' },
                                      ],
                                    },
                                  ],
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
                { title: 'Cấp 4 · QUIC trên UDP', summary: 'Loại bỏ Head-of-Line Blocking ở tầng giao vận.' },
              ],
            },
            { title: 'Cấp 3 · REST & GraphQL', summary: 'Hai phong cách thiết kế API phổ biến.' },
          ],
        },
        { title: 'Cấp 2 · Hệ thống phân giải DNS', summary: 'Chuyển tên miền sang địa chỉ IP qua truy vấn đệ quy.' },
      ],
    },
    {
      title: 'Cấp 1 · Tầng Lưu trữ & CSDL',
      summary: 'Quản lý dữ liệu bền vững trên ổ đĩa với ACID và WAL.',
      children: [
        {
          title: 'Cấp 2 · SQLite Engine',
          summary: 'CSDL nhúng không cần server, lưu gọn trong 1 file duy nhất.',
          children: [
            { title: 'Cấp 3 · Write-Ahead Log (WAL)', summary: 'Cho phép đọc và ghi đồng thời, phục hồi an toàn khi mất điện.' },
            { title: 'Cấp 3 · B-Tree Page Cache', summary: 'Tổ chức bảng và index theo trang 4 KB.' },
          ],
        },
      ],
    },
  ],
};

export async function seedDevLibraryDocuments(): Promise<void> {
  const existing = await listLibraryDocuments();
  const existingDoc1 = existing.find(d => d.id === 'dev-doc-1');
  const existingDoc4 = existing.find(d => d.id === 'dev-doc-4');
  const existingDoc5 = existing.find(d => d.id === 'dev-doc-5');
  if (existingDoc1 && !existingDoc1.mindmap) {
    await saveLibraryDocument({ ...existingDoc1, mindmap: SAMPLE_CPP_MINDMAP, updatedAt: Date.now() });
  }
  if (existingDoc4 && !existingDoc4.mindmap) {
    await saveLibraryDocument({ ...existingDoc4, mindmap: SAMPLE_SQL_MINDMAP, updatedAt: Date.now() });
  }
  if (!existingDoc5) {
    await addLibraryFile({
      id: 'dev-doc-5',
      subjectId: DEV_SEED_SUBJECT_ID,
      file: new Blob(['# Kiến trúc Hệ thống (Test cây 10 cấp)\nFile mẫu dùng để kiểm tra sơ đồ tư duy độ cao 10 cấp.\n'], { type: 'text/markdown' }),
      fileName: 'kien-truc-he-thong-10-cap.md',
      title: 'Test Mind Map 10 cấp · Kiến trúc Hệ thống',
      topics: ['Khối code & Con trỏ'],
      note: 'Test case sơ đồ cây độ sâu 10 cấp với transition mượt.',
      createdAt: Date.now(),
      mindmap: SAMPLE_DEEP_10_MINDMAP,
    });
  }
  const existingIds = new Set(existing.map(d => d.id));
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;

  const samples: Array<{ id: string; subjectId: string; title: string; fileName: string; mime: string; content: BlobPart; topics: string[]; note: string; createdAt: number; mindmap?: MindMapNode }> = [
    {
      id: 'dev-doc-1',
      subjectId: DEV_SEED_SUBJECT_ID,
      title: 'Tóm tắt Con trỏ & Bộ nhớ C++',
      fileName: 'tom-tat-con-tro-cpp.md',
      mime: 'text/markdown',
      content: `# Tóm tắt Con trỏ & Bộ nhớ C++

> Tài liệu mẫu để test **Document Workspace**: thử chuyển **Đọc ↔ Chỉnh sửa**, bấm **Zoom (+/-)**, mở **Mục lục** bên trái và nhấn **Ctrl+S** để lưu.

## 1. Con trỏ cơ bản
- \`int *p = &a;\` lưu địa chỉ của biến \`a\`.
- \`*p += 5;\` thay đổi trực tiếp giá trị của \`a\`.

\`\`\`cpp
int a = 10;
int *p = &a;
*p += 5; // a = 15
\`\`\`

## 2. So sánh Stack và Heap

| Tiêu chí | Stack | Heap |
| --- | --- | --- |
| Tốc độ cấp phát | Rất nhanh | Chậm hơn |
| Quản lý bộ nhớ | Tự động theo scope | Thủ công (\`new\` / \`delete\`) |

## 3. Lưu ý cấp phát động
- Dùng \`new\` đi cặp với \`delete\`.
- Dùng \`new[]\` đi cặp với \`delete[]\`.
`,
      topics: ['Khối code & Con trỏ'],
      note: 'Tài liệu ôn chương 3, dùng tốt để sinh câu hỏi trắc nghiệm code.',
      createdAt: now - day,
      mindmap: SAMPLE_CPP_MINDMAP,
    },
    {
      id: 'dev-doc-2',
      subjectId: DEV_SEED_SUBJECT_ID,
      title: 'Slide bài giảng C++ (PDF mẫu)',
      fileName: 'slide-chuong-3-cpp.pdf',
      mime: 'application/pdf',
      content: SAMPLE_PDF_BYTES,
      topics: ['Khối code & Con trỏ', 'Công thức toán học'],
      note: 'File PDF mẫu mở trực tiếp trong trình duyệt.',
      createdAt: now - 2 * day,
    },
    {
      id: 'dev-doc-3',
      subjectId: DEV_SEED_SUBJECT_ID,
      title: 'Sơ đồ kiến trúc bộ nhớ (Ảnh minh họa)',
      fileName: 'so-do-bo-nho.svg',
      mime: 'image/svg+xml',
      content: `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="220" viewBox="0 0 480 220"><rect width="480" height="220" rx="14" fill="#f7f6f2" stroke="#d8e3de"/><text x="240" y="38" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="bold" fill="#10223a">So do Stack &amp; Heap</text><rect x="40" y="64" width="170" height="120" rx="10" fill="#def4ed" stroke="#006b63"/><text x="125" y="128" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="bold" fill="#006b63">STACK (Bien cuc bo)</text><rect x="270" y="64" width="170" height="120" rx="10" fill="#fff2d4" stroke="#825000"/><text x="355" y="128" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="bold" fill="#825000">HEAP (Cap phat dong)</text></svg>`,
      topics: [],
      note: 'Chưa gắn chủ đề — dùng để test mục Chưa phân loại.',
      createdAt: now - 3 * day,
    },
    {
      id: 'dev-doc-4',
      subjectId: DEV_SEED_DB_SUBJECT_ID,
      title: 'Đề cương ôn tập SQL & Chuẩn hóa 3NF',
      fileName: 'de-cuong-csdl.txt',
      mime: 'text/plain',
      content: `DE CUONG CO SO DU LIEU\n1. SQL co ban: SELECT, WHERE, GROUP BY, HAVING, INNER JOIN.\n2. Chuan hoa: 1NF -> 2NF -> 3NF (loai bo phu thuoc bac cau).\n3. Indexing: B-Tree / B+Tree toi uu truy van khoang.\n`,
      topics: ['SQL cơ bản', 'Chuẩn hóa', 'Indexing'],
      note: 'Tóm tắt trọng tâm thi cuối kỳ.',
      createdAt: now - day,
      mindmap: SAMPLE_SQL_MINDMAP,
    },
    {
      id: 'dev-doc-5',
      subjectId: DEV_SEED_SUBJECT_ID,
      title: 'Đề cương mẫu định dạng Word (.docx)',
      fileName: 'de-cuong-mau-word.docx',
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      content: new Uint8Array(createZip([
        {
          name: 'word/document.xml',
          data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Đề cương ôn tập Word (.docx)</w:t></w:r></w:p>
    <w:p><w:r><w:t>File </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>.docx</w:t></w:r><w:r><w:t> này mở ở chế độ </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>Chỉ đọc (Read-only)</w:t></w:r><w:r><w:t> để bảo toàn 100% định dạng gốc.</w:t></w:r></w:p>
    <w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>1. Các thao tác hỗ trợ</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Phóng to / Thu nhỏ trực tiếp trong Workspace</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Bấm "Tạo bản sao .md để sửa" để biên tập bằng Tiptap</w:t></w:r></w:p>
    <w:tbl>
      <w:tr><w:tc><w:p><w:r><w:t>Định dạng</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Chế độ</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>.md / .txt</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Đọc + Chỉnh sửa + Lưu trực tiếp</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>.docx</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Read-only + Tạo bản sao .md</w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
  </w:body>
</w:document>`,
        },
      ])),
      topics: ['Định dạng chữ & Màu sắc'],
      note: 'File Word mẫu để test chế độ Read-only + Tạo bản sao .md.',
      createdAt: now - Math.floor(day / 2),
    },
    {
      id: 'dev-doc-6',
      subjectId: DEV_SEED_SUBJECT_ID,
      title: 'Ghi chú nhanh trước giờ thi (.txt)',
      fileName: 'ghi-chu-nhanh.txt',
      mime: 'text/plain',
      content: `GHI CHU NHANH\n- Kiem tra con tro null truoc khi dereference.\n- Luon giai phong bo nho dong sau khi dung.\n- Thu bam nut Chinh sua de sua truc tiep file .txt nay va nhan Ctrl+S.\n`,
      topics: ['Khối code & Con trỏ'],
      note: 'File .txt mẫu để test chỉnh sửa & lưu trực tiếp.',
      createdAt: now - Math.floor(day / 3),
    },
  ];

  for (const s of samples) {
    if (existingIds.has(s.id)) continue;
    await addLibraryFile({
      id: s.id,
      subjectId: s.subjectId,
      file: new Blob([s.content], { type: s.mime }),
      fileName: s.fileName,
      title: s.title,
      topics: s.topics,
      note: s.note,
      createdAt: s.createdAt,
      mindmap: s.mindmap,
    });
  }
}
