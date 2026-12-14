// The versioned seed keeps existing accounts and exports compatible.
const faceOptions = {
  skin: ["Ten rengi", ["#ffe0bd","#f6ba87","#dd915a","#b96c41","#915032","#603729"], ["Krem","Şeftali","Bal","Bronz","Kestane","Kakao"]],
  shape: ["Yüz şekli", null, ["Yuvarlak","Oval","Köşeli"]],
  hair: ["Saç modeli", null, ["Dalgalı","Kıvırcık","Kâkül","Topuz","Kısa","Saçsız"]],
  dye: ["Saç rengi", ["#272332","#593428","#a74726","#eaa337","#ded8ce","#854ab6","#207d81"], ["Siyah","Kahve","Kızıl","Sarı","Gümüş","Mor","Turkuaz"]],
  eyes: ["Göz şekli", null, ["Yuvarlak","Badem","Gülen","Göz kırpan"]],
  iris: ["Göz rengi", ["#513023","#208675","#397fc5","#76794b","#7951ab"], ["Kahverengi","Yeşil","Mavi","Ela","Mor"]],
  brows: ["Kaşlar", null, ["Yay","Düz","Kalkık"]],
  smile: ["İfade", null, ["Neşeli","Gülümseyen","Sakin","Şaşkın"]],
  specs: ["Gözlük", null, ["Yok","Yuvarlak","Köşeli"]],
  bg: ["Arka plan", ["#ffd480","#a5e5ce","#cbb9ff","#ffad9c","#9dd7ff","#edb4d9"], ["Güneş","Nane","Lavanta","Mercan","Gökyüzü","Pembe"]],
  gender: ["Cinsiyet", null, ["Nötr","Kadın","Erkek"]]
};

function faceFromAccount(user) {
  const legacy = { violet:4, sunset:4, ocean:3, mint:3, rose:5, slate:3 };
  const fallback = [legacy[user.avatarColor] ?? 2,0,0,1,0,0,0,0,0,0,0];
  const values = /^(?:face1-[0-9]{10}|face2-[0-9]{11})$/.test(user.avatarSeed) ? user.avatarSeed.slice(6) : fallback;
  return Object.fromEntries(Object.entries(faceOptions).map(([key, option], i) =>
    [key, Number(values[i]) < option[2].length ? Number(values[i]) : fallback[i]]));
}

function faceArt(face) {
  const tint = key => faceOptions[key][1][face[key]];
  const hair = tint("dye");
  const skin = tint("skin");
  const feminine = face.gender === 1;
  const masculine = face.gender === 2;
  const jaw = [
    "M18 50Q18 14 60 14T102 50V70C102 120 18 120 18 70Z",
    "M23 51Q23 15 60 15T97 51V66C97 125 23 125 23 66Z",
    "M20 50Q20 16 60 16T100 50V80Q100 105 60 105T20 80Z"
  ][face.shape];
  const styles = [
    '<path d="M16 67Q3 26 31 20C40 3 69 20 84 7Q89 13 86 20Q115 26 103 66L97 56Q96 37 82 35Q51 53 31 39Q21 47 23 58Z"/>',
    '<path d="M18 69Q-1 62 10 45Q1 29 20 24Q23 6 43 13Q56-2 72 12Q93 4 98 24Q118 28 108 45Q121 64 102 70L96 49Q80 52 77 39Q60 51 46 39Q38 52 25 47Z"/>',
    '<path d="M13 80V49Q13 9 60 9T107 49V80L98 68L92 42H66L61 30L60 42H26L22 68Z"/>',
    '<circle cx="61" cy="17" r="17"/><path d="M17 65Q8 13 60 18Q113 13 103 65Q95 37 60 31Q31 42 17 65"/>',
    '<path d="M18 62Q5 11 60 11T102 62L91 37Q60 41 29 37Z"/>',
    ""
  ];
  const eye = side => {
    if (face.eyes === 2 || (face.eyes === 3 && side === 1))
      return '<path d="M-9 2Q0-10 9 2" fill="none" stroke="#30242b" stroke-width="4" stroke-linecap="round"/>';
    return `<g transform="scale(1 ${face.eyes===1 ? .68 : 1})"><ellipse rx="11" ry="13" fill="white"/><circle r="8.5" fill="${tint("iris")}"/><circle r="5" fill="#211c2a"/><circle cx="3" cy="-4" r="3" fill="#fff"/></g>`;
  };
  const mouths = [
    '<path fill="#562539" d="M45 82Q60 85 75 82C74 101 46 101 45 82"/><path fill="white" d="M47 82Q60 84 73 82L71 86H49Z"/><path fill="#fb7482" d="M51 93Q60 87 69 93Q60 101 51 93"/>',
    '<path d="M47 84Q60 96 73 84" fill="none" stroke="#50212a" stroke-width="4" stroke-linecap="round"/>',
    '<path stroke="#50212a" stroke-width="4" stroke-linecap="round" d="M52 87H68"/>',
    '<ellipse cy="88" cx="60" rx="6" ry="7" fill="#532633"/>'
  ];
  return `<svg viewBox="0 0 120 120" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
    <rect width="120" height="120" fill="${tint("bg")}"/>
    <path fill="white" opacity=".18" d="M0 0H120L0 85Z"/>
    ${feminine && face.hair < 2 ? `<path fill="${hair}" d="M15 45Q7 74 5 93Q10 116 47 106H85Q115 107 115 92L105 45Z"/>` : ""}
    ${face.hair===2 ? `<rect x="13" y="39" width="94" height="63" rx="15" fill="${hair}"/>` : ""}
    <g fill="${skin}"><circle cx="20" cy="67" r="12"/><circle cx="100" cy="67" r="12"/>
    <path transform="translate(0 4)" d="${jaw}" fill="#49251f" opacity=".16"/><path d="${jaw}"/></g>
    <path d="${jaw}" fill="none" stroke="#58241e" opacity=".12" stroke-width="2"/>
    ${masculine ? `<path d="M31 89Q60 113 89 89Q60 119 31 89" fill="${hair}" opacity=".45"/>` : ""}
    <g fill="${hair}">${styles[face.hair]}</g>
    ${[-1,1].map(side=>`<g transform="translate(${60+side*19} 63)">
      <ellipse cx="${side*8}" cy="13" rx="8" ry="4" fill="#f96856" opacity=".46"/>
      <path transform="scale(${-side} 1)" d="${["M-8-15Q0-21 7-16","M-8-16H7","M-8-20L7-15"][face.brows]}" fill="none" stroke="${hair}" stroke-width="${masculine ? 6 : feminine ? 3 : 4}" stroke-linecap="round"/>
      <g transform="scale(${masculine ? ".93 .84" : "1 1"})">
        ${eye(side)}
        ${feminine ? `<path transform="scale(${side} 1) translate(0 ${face.eyes===2 || (face.eyes===3 && side===1) ? 6 : face.eyes===1 ? 3 : 0})" d="M-5-10Q4-16 10-7L15-10M7-10L11-15" stroke="#30242b" fill="none" stroke-width="3" stroke-linecap="round"/>` : ""}
      </g>
      ${feminine ? `<circle cx="${side*23}" cy="14" r="4" fill="#ffd460" stroke="#fff3bd" stroke-width="1.5"/>` : ""}
      ${face.specs ? `<rect x="-16" y="-14" width="32" height="28" rx="${face.specs===1 ? 15 : 6}" stroke="#242237" stroke-width="3.5" fill="none"/>` : ""}
    </g>`).join("")}
    ${face.specs ? '<path d="M56 61H64" stroke="#242237" stroke-width="4"/>' : ""}
    <path d="M56 74Q60 77 64 74" stroke="#572a2a" stroke-width="3" fill="none" opacity=".45" stroke-linecap="round"/>
    ${mouths[face.smile]}
  </svg>`;
}

function applyAvatarStyle() {
  const art = faceArt(faceFromAccount(authUser));
  document.querySelectorAll(".avatar").forEach(el => { el.innerHTML = art; });
}

function setupFaceEditor() {
  const dialog = $("faceEditor");
  const controls = $("faceChoices");
  const message = $("avatarSaveMessage");
  const tabs = [["gender","skin","shape","bg"],["hair","dye"],["eyes","iris","brows"],["smile","specs"]];
  let draft, tab;
  function refresh() {
    $("facePreview").innerHTML = faceArt(draft);
    dialog.querySelectorAll("[data-face-tab]").forEach(el => el.setAttribute("aria-pressed", Number(el.dataset.faceTab) === tab));
    controls.innerHTML = tabs[tab].map(key => {
      const [title, colors, labels] = faceOptions[key];
      return `<fieldset><legend>${title}<small>${labels[draft[key]]}</small></legend><div class="${colors ? "tones" : "features"}">${labels.map((name, index) =>
        `<button type="button" data-key="${key}" data-value="${index}" title="${name}" aria-label="${name}" aria-pressed="${draft[key]===index}">${colors ? `<i style="background:${colors[index]}"></i>` : key==="gender" ? name : faceArt({...draft, [key]: index})}</button>`
      ).join("")}</div></fieldset>`;
    }).join("");
    message.textContent = "";
    if (tab === 2 && draft.eyes === 2) {
      controls.querySelector('[data-key="iris"]').closest("fieldset").hidden = true;
    }
  }
  document.querySelectorAll("[data-edit-face]").forEach(trigger => trigger.addEventListener("click", () => {
    if (playerReady && player?.getPlayerState() === YT.PlayerState.PLAYING) togglePlayPause();
    closeProfileMenu();
    if (trigger.closest("#profileMenu")) $("headerProfileButton").focus();
    draft = faceFromAccount(authUser);
    tab = 0;
    refresh();
    dialog.showModal();
    dialog.scrollTop = 0;
  }));
  dialog.querySelectorAll("[data-face-tab]").forEach(button => button.onclick = () => {
    tab = Number(button.dataset.faceTab);
    refresh();
  });
  controls.onclick = event => {
    const button = event.target.closest("[data-key]");
    if (!button) return;
    const {key,value} = button.dataset;
    draft[key] = Number(value);
    refresh();
    controls.querySelector(`[data-key="${key}"][aria-pressed=true]`).focus({preventScroll:true});
  };
  $("shuffleFace").onclick = () => {
    for (const key of Object.keys(draft)) if (key !== "gender") draft[key] = Math.floor(Math.random()*faceOptions[key][2].length);
    refresh();
  };
  $("resetFace").onclick = () => { draft = faceFromAccount(authUser); refresh(); };
  $("closeFace").onclick = () => dialog.close();
  dialog.oncancel = event => { if (dialog.hasAttribute("aria-busy")) event.preventDefault(); };
  $("saveAvatarButton").onclick = async () => {
    if (!authUser || dialog.hasAttribute("aria-busy")) return;
    const avatarSeed = "face2-" + Object.keys(faceOptions).map(key => draft[key]).join("");
    dialog.setAttribute("aria-busy","true");
    dialog.querySelectorAll("button").forEach(button => button.disabled = true);
    message.textContent = "Kaydediliyor…";
    try {
      const result = await apiRequest("/api/profile/update", {
        method: "POST", body: JSON.stringify({name: authUser.name, avatarSeed})
      });
      authUser = result.user;
      updateProfileUI();
      dialog.close();
      showAppNotice("Avatarın kaydedildi.", "success");
    } catch (error) { message.textContent = error.message; }
    finally {
      dialog.removeAttribute("aria-busy");
      dialog.querySelectorAll("button").forEach(button => button.disabled = false);
    }
  };
}
