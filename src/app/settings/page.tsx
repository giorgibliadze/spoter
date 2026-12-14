"use client";
import { SlidersHorizontal, ShieldCheck, Cpu } from "lucide-react";
import { useApp } from "@/stores/useApp";
export default function Settings() {
  const settings = useApp((s) => s.settings),
    configure = useApp((s) => s.configure);
  return (
    <main className="document-page">
      <div className="document-heading">
        <span className="eyebrow">ანალიზის კონფიგურაცია</span>
        <h1>
          პარამეტრები<span>.</span>
        </h1>
        <p>ცვლილებები მოქმედებს მიმდინარე სესიაში და ახალ გამოთვლაზე.</p>
      </div>
      <div className="practice-grid">
        <section className="panel settings-panel">
          <div className="panel-heading">
            <SlidersHorizontal size={18} />
            <h2>გამოთვლის პარამეტრები</h2>
          </div>
          <label className="field-label">
            მონტე კარლოს ნიმუშების რაოდენობა
            <select
              value={settings.samples}
              onChange={(e) => configure({ samples: +e.target.value })}
            >
              {[1000, 5000, 10000, 25000, 50000].map((n) => (
                <option key={n} value={n}>
                  {n.toLocaleString("ka-GE")} ნიმუში
                </option>
              ))}
            </select>
          </label>
          <p className="tiny muted">
            თითოეული მიმართულების კუთხე ნორმალური განაწილებით იცვლება.
            ცდომილების პარამეტრი განსაზღვრავს ერთ სტანდარტულ გადახრას; ეს
            მოდელის დაშვებაა.
          </p>
          <label className="toggle-setting">
            <span>
              <strong>გამონაკლისების გამორიცხვა</strong>
              <small>ურთიერთშეთანხმებული ხაზების მოძიება</small>
            </span>
            <input
              type="checkbox"
              checked={settings.robust}
              onChange={(e) => configure({ robust: e.target.checked })}
            />
          </label>
          <label className="toggle-setting">
            <span>
              <strong>მიკერძოების კორექცია</strong>
              <small>მხოლოდ კალიბრაციის ისტორიის მიხედვით</small>
            </span>
            <input
              type="checkbox"
              checked={settings.biasCorrection}
              onChange={(e) => configure({ biasCorrection: e.target.checked })}
            />
          </label>
          <p className="tiny muted">
            კორექცია აკლებს საშუალო ნორმალიზებულ X/Y მიკერძოებას. შეფასების
            ჩანაწერები ამ გამოთვლაში არ მონაწილეობს. შესაბამისი ისტორიის გარეშე
            კორექცია ნულის ტოლია.
          </p>
          <label className="field-label">
            შეფასების ტოლერანტობა (პქ)
            <input
              type="number"
              min="1"
              max="10000"
              value={settings.tolerance}
              onChange={(e) =>
                configure({
                  tolerance: Math.max(1, Math.min(10000, +e.target.value)),
                })
              }
            />
          </label>
        </section>
        <div className="stack">
          <section className="panel">
            <div className="panel-heading">
              <ShieldCheck size={18} />
              <h2>ფოტოები თქვენს მოწყობილობაზეა</h2>
            </div>
            <p className="muted small">
              ფოტოები სერვერზე არ იგზავნება. ფაილების ანალიზი, გამოთვლები და
              ისტორია მუშავდება ბრაუზერში. ანგარიშები, ბაზა და ფასიანი API არ
              არის საჭირო.
            </p>
            <p className="muted small">
              მედიაფაილები მეხსიერებაში რჩება და გვერდის განახლებისას იშლება.
              ისტორია ადგილობრივად ინახება; საჭიროებისას გამოიყენეთ JSON
              ექსპორტი.
            </p>
          </section>
          <section className="panel">
            <div className="panel-heading">
              <Cpu size={18} />
              <h2>ავტომატური ანალიზის მოდელები</h2>
            </div>
            <p className="muted small">
              პირველად პროექტის საქაღალდეში გაუშვით:
            </p>
            <code className="command">npm run models</code>
            <p className="muted small">
              დაყენდება სახის დეტექტორი, სახის საკვანძო წერტილებისა და სხეულის
              პოზის მოდელები. საჭირო ხდება ინტერნეტი მხოლოდ ჩამოტვირთვისთვის.
              ხელით მონიშვნა მოდელების გარეშეც მუშაობს.
            </p>
            <p className="tiny warning">
              დაბალი გარჩევადობის სახის ირისი ხშირად გაურჩეველია. თავის
              მიახლოებითი პოზა და თვალების მიმართულება განსხვავებული ნიშნებია.
              ავტომატური მზერა არ არის კალიბრირებული თვალის ტრეკინგი.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
