import {
  Benefits,
  pitch,
  DeviceSource,
  Tour,
  Publishing,
} from "../features/public/Publishing";
import { GameShelf } from "../features/public/GameShelf";
import { useJourney } from "../features/public/useJourney";
import { useEffect } from "react";
import { useUi } from "../state/store";
import { games } from "../features/catalog";
import { DesignAction, DesignField } from "../components/DesignControls";
const imgImageAzcade = "/assets/b60b3ec4979d9868.png";
const imgImage = "/assets/21106ffd121eadd0.png";
const imgImageAGameGoingFromBuildToReviewToAPlayersPhone =
  "/assets/7f59b32c5952bb9b.png";
const imgDirectionalArrows = "/assets/a9c9763177aa6d18.svg";
const imgCartridge = "/assets/f9c20a725dc2a50a.svg";
const imgGamepad = "/assets/de74caa81b8e04e0.svg";
const imgSmartphone = "/assets/a7171b17415dffbd.svg";
const imgPixelSparkles = "/assets/04c7419509e1b01a.svg";
const imgIcon = "/assets/846028810c835cc0.svg";
const imgIcon1 = "/assets/1cdb39a96190c2e0.svg";
const imgIcon2 = "/assets/f9bcf32ed9c55301.svg";
const imgIcon3 = "/assets/534065263e82c659.svg";

export default function Component01Landing() {
  const journey = useJourney();
  useEffect(() => {
    const id =
      location.hash === "#examples"
        ? "3285:165"
        : location.hash === "#how"
          ? "3285:77"
          : "";
    if (id)
      requestAnimationFrame(() =>
        document.querySelector('[data-node-id="' + id + '"]')?.scrollIntoView(),
      );
  }, []);
  const slide = useUi((s) => s.slide);
  const game = games[slide] ?? games[0];
  return (
    <div
      className="bg-[#190c10] content-stretch flex flex-col items-start relative size-full"
      data-node-id="3285:2"
      data-name="01 Landing"
    >
      <div
        className="content-stretch flex flex-col items-start relative shrink-0 w-full"
        data-node-id="3285:3"
        data-name="Body"
      >
        <header
          className="backdrop-blur-[16px] bg-[#190c109e] border-[#fff0dd14] border-b border-solid content-stretch flex flex-col items-start relative shrink-0 w-full"
          data-node-id="3285:5"
          data-name="Header"
        >
          <div
            className="content-stretch flex flex-col items-center relative shrink-0 w-full"
            data-node-id="3285:20"
            data-name="Container:margin"
          >
            <div
              className="content-stretch flex gap-[20px] h-[64px] items-center max-w-[1240px] px-[24px] relative shrink-0 w-[1240px]"
              data-node-id="3285:6"
              data-name="Container"
            >
              <DesignAction
                className="content-stretch flex gap-[12px] items-center relative shrink-0"
                data-node-id="3285:7"
                data-name="Link"
              >
                <div
                  className="h-[18px] relative shrink-0 w-[98px]"
                  data-node-id="3285:8"
                  data-name="Image (AZCADE)"
                >
                  <img
                    alt=""
                    className="absolute inset-0 max-w-none object-cover pointer-events-none size-full"
                    src={imgImageAzcade}
                  />
                </div>
              </DesignAction>
              <nav
                className="h-[22px] relative shrink-0 w-[261.969px]"
                data-node-id="3285:9"
                data-name="Navigation"
              >
                <DesignAction
                  className="absolute h-[35px] left-0 rounded-[8px] top-[-7px] w-[116.203px]"
                  data-node-id="3285:10"
                  data-name="Link"
                >
                  <p
                    className="[word-break:break-word] absolute font-body font-[600] leading-[22px] left-[10px] not-italic text-[15px] text-[color:#e3c8bc] top-[6px] whitespace-nowrap"
                    data-node-id="3285:11"
                  >
                    How it works
                  </p>
                </DesignAction>
                <DesignAction
                  className="absolute h-[35px] left-[116.2px] rounded-[8px] top-[-7px] w-[145.766px]"
                  data-node-id="3285:13"
                  data-name="Link"
                >
                  <p
                    className="[word-break:break-word] absolute font-body font-[600] leading-[22px] left-[10px] not-italic text-[15px] text-[color:#e3c8bc] top-[6px] whitespace-nowrap"
                    data-node-id="3285:14"
                  >
                    Listing examples
                  </p>
                </DesignAction>
              </nav>
              <div
                className="content-stretch flex flex-[1_0_0] items-start justify-end min-w-px relative"
                data-node-id="3285:19"
                data-name="Container:align"
              >
                <DesignAction
                  className="border border-[#9f7779] border-solid content-stretch flex gap-[8px] items-center justify-center min-h-[36px] px-[16px] relative rounded-[999px] shrink-0"
                  data-node-id="3285:16"
                  data-name="Link"
                >
                  <p
                    className="[word-break:break-word] font-body font-[700] leading-[20px] not-italic relative shrink-0 text-[15px] text-[color:#fff0dd] whitespace-nowrap"
                    data-node-id="3285:17"
                  >
                    Sign in to Studio
                  </p>
                </DesignAction>
              </div>
            </div>
          </div>
        </header>
        <div
          className="content-stretch flex flex-col items-center relative shrink-0 w-full"
          data-node-id="3285:443"
          data-name="Main Content:margin"
        >
          <main
            className="content-stretch flex flex-col items-start max-w-[1240px] px-[24px] relative shrink-0 w-[1240px]"
            data-node-id="3285:21"
            data-name="Main Content"
          >
            <div
              className="content-stretch flex flex-col h-[470px] items-start relative shrink-0 w-full"
              data-node-id="3285:441"
              data-name="Section:margin"
            >
              <div
                className="absolute border-[#9f777973] border-b border-solid h-[470px] left-[-44px] min-h-[470px] overflow-clip top-0 w-[1280px]"
                data-node-id="3285:22"
                data-name="Section"
              >
                <div
                  className="absolute h-[469px] left-[574.47px] overflow-clip top-0 w-[705.531px]"
                  data-node-id="3285:24"
                  data-name="Listing examples"
                >
                  <div
                    className="absolute h-[529px] left-[-0.23px] top-0 w-[706px]"
                    data-node-id="3285:26"
                    data-name="Image"
                  >
                    <img
                      alt=""
                      className="absolute inset-0 max-w-none object-cover pointer-events-none size-full"
                      src={game.hero || game.image}
                    />
                  </div>
                  <div
                    className="absolute bg-gradient-to-b from-[#190c1000] from-[30%] h-[469px] left-0 to-[#190c10eb] to-[88%] top-0 via-[#190c108c] via-[55%] w-[705.516px]"
                    data-node-id="3285:27"
                    data-name="Text"
                  />
                  <div
                    className="absolute content-stretch flex items-end justify-between left-[91.72px] top-[318.45px] w-[569.813px]"
                    data-node-id="3285:28"
                    data-name="Container"
                  >
                    <div
                      className="content-stretch flex flex-col items-start relative shrink-0 w-[441.547px]"
                      data-node-id="3285:29"
                      data-name="Container"
                    >
                      <div
                        className="content-stretch flex flex-col items-start relative shrink-0 w-full"
                        data-node-id="3285:30"
                        data-name="Container"
                      >
                        <p
                          className="[word-break:break-word] font-body font-[700] leading-[22px] not-italic relative shrink-0 text-[12px] text-[color:#e3c8bc] tracking-[0.96px] uppercase whitespace-nowrap"
                          data-node-id="3285:31"
                        >
                          Listing example · {slide + 1}/5
                        </p>
                      </div>
                      <div
                        className="content-stretch flex flex-col h-[37px] items-start relative shrink-0 w-[442px]"
                        data-node-id="3285:41"
                        data-name="Container:transform"
                      >
                        <div
                          className="absolute flex h-[37px] items-center justify-center left-[-0.06px] top-0 w-[447.2px]"
                          data-node-id="3285:33"
                        >
                          <div className="-skew-x-8 flex-none scale-y-99">
                            <div
                              className="content-stretch flex flex-col h-[37.364px] items-start relative w-[442px]"
                              data-name="Container"
                            >
                              <p
                                className="[word-break:break-word] font-display font-[900] font-black leading-[36.736px] relative shrink-0 text-[36.016px] text-[color:#fff0dd] whitespace-nowrap"
                                data-node-id="3285:34"
                              >
                                {game.title}
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                      <div
                        className="content-stretch flex gap-[8px] h-[28px] items-center pt-[6px] relative shrink-0 w-[441.547px]"
                        data-node-id="3285:36"
                        data-name="Container"
                      >
                        <div
                          className="content-stretch flex flex-col h-[14px] items-start relative shrink-0 w-[4px]"
                          data-node-id="3285:40"
                          data-name="Text:transform"
                        >
                          <div
                            className="absolute flex h-[14px] items-center justify-center left-[-2.55px] top-0 w-[9.096px]"
                            data-node-id="3285:37"
                          >
                            <div className="-skew-x-20 flex-none scale-y-94">
                              <div
                                className="bg-[#f35b52] h-[14.898px] relative w-[4px]"
                                data-name="Text"
                              />
                            </div>
                          </div>
                        </div>
                        <p
                          className="[word-break:break-word] font-body font-[500] leading-[22px] not-italic relative shrink-0 text-[15px] text-[color:#e3c8bc] whitespace-nowrap"
                          data-node-id="3285:38"
                        >
                          {game.studio ? "by " + game.studio : game.genre}
                        </p>
                      </div>
                    </div>
                    <DesignAction
                      className="border-[#fff0dd73] border-b border-solid content-stretch flex flex-col items-start py-[8px] relative shrink-0"
                      data-node-id="3285:43"
                      data-name="Text"
                    >
                      <p
                        className="[word-break:break-word] font-body font-[500] font-medium leading-[22px] relative shrink-0 text-[15px] text-[color:#fff0dd] whitespace-nowrap"
                        data-node-id="3285:44"
                        style={{
                          fontVariationSettings: '"CTGR" 0, "wdth" 100',
                        }}
                      >
                        View listing →
                      </p>
                    </DesignAction>
                  </div>
                  <div
                    className="absolute content-stretch flex items-center justify-center left-[84.66px] top-[429px] w-[620.875px]"
                    data-node-id="3285:45"
                    data-name="Container"
                  >
                    <div
                      className="content-stretch flex gap-[4px] items-start relative shrink-0"
                      data-node-id="3285:46"
                      data-name="Container"
                    >
                      {games.slice(0, 5).map((g, i) => (
                        <button
                          key={g.slug}
                          className="slide-dot"
                          aria-label={"Show " + g.title}
                          aria-pressed={slide === i}
                          onClick={() => useUi.getState().setSlide(i)}
                        />
                      ))}
                    </div>
                  </div>
                </div>
                <div
                  className="absolute h-[469px] left-0 top-0 w-[614.391px]"
                  data-node-id="3285:58"
                  data-name="Container"
                >
                  <div
                    className="absolute blur-[24px] h-[563px] left-[-61.54px] top-[-47.07px] w-[676px]"
                    data-node-id="3285:59"
                    style={{
                      backgroundImage:
                        "url(\"data:image/svg+xml;utf8,<svg viewBox='0 0 676 563' xmlns='http://www.w3.org/2000/svg' preserveAspectRatio='none'><rect x='0' y='0' height='100%' width='100%' fill='url(%23grad)' opacity='1'/><defs><radialGradient id='grad' gradientUnits='userSpaceOnUse' cx='0' cy='0' r='10' gradientTransform='matrix(0 -25.335 -27.04 0 169 197.05)'><stop stop-color='rgba(243,91,82,0.14)' offset='0'/><stop stop-color='rgba(243,91,82,0)' offset='0.7'/></radialGradient></defs></svg>\"), url(\"data:image/svg+xml;utf8,<svg viewBox='0 0 676 563' xmlns='http://www.w3.org/2000/svg' preserveAspectRatio='none'><rect x='0' y='0' height='100%' width='100%' fill='url(%23grad)' opacity='1'/><defs><radialGradient id='grad' gradientUnits='userSpaceOnUse' cx='0' cy='0' r='10' gradientTransform='matrix(0 -22.52 -23.66 0 473.2 422.25)'><stop stop-color='rgba(243,91,82,0.22)' offset='0'/><stop stop-color='rgba(243,91,82,0)' offset='0.7'/></radialGradient></defs></svg>\")",
                    }}
                    data-name="Text"
                  />
                  <div
                    className="absolute flex h-[78.074px] items-center justify-center left-[44.16px] top-[126.5px] w-[560.973px]"
                    data-node-id="3285:60"
                  >
                    <div className="-skew-x-8 flex-none scale-y-99">
                      <div
                        className="content-stretch flex flex-col items-start relative w-[550px]"
                        role="heading"
                        aria-level={1}
                        data-name="Heading 1"
                      >
                        <div
                          className="content-stretch flex flex-col h-[43.423px] items-start overflow-clip pb-[3.982px] pr-[3.982px] relative shrink-0 w-full"
                          data-node-id="3285:61"
                          data-name="Text"
                        >
                          <div
                            className="content-stretch flex flex-col items-start relative shrink-0 w-full"
                            data-node-id="3285:62"
                            data-name="Text"
                          >
                            <p
                              className="[word-break:break-word] font-display font-[900] font-black leading-[39.026px] relative shrink-0 text-[39.822px] text-[color:#fff0dd] tracking-[-0.7964px] uppercase whitespace-nowrap"
                              data-node-id="3285:63"
                            >
                              Publish your game.
                            </p>
                          </div>
                        </div>
                        <div
                          className="content-stretch flex flex-col h-[35.419px] items-start relative shrink-0 w-full"
                          data-node-id="3285:68"
                          data-name="Text:margin"
                        >
                          <div
                            className="absolute content-stretch flex flex-col h-[43.423px] items-start left-0 overflow-clip pb-[3.982px] pr-[3.982px] top-[-4px] w-[550px]"
                            data-node-id="3285:65"
                            data-name="Text"
                          >
                            <div
                              className="content-stretch flex flex-col items-start relative shrink-0 w-full"
                              data-node-id="3285:66"
                              data-name="Text"
                            >
                              <p
                                className="[word-break:break-word] font-display font-[900] font-black leading-[39.026px] relative shrink-0 text-[39.822px] text-[color:#fff0dd] tracking-[-0.7964px] uppercase whitespace-nowrap"
                                data-node-id="3285:67"
                              >
                                On Seeker.
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <p
                    className="[word-break:break-word] absolute font-body font-[400] leading-[27px] left-[44.2px] not-italic text-[18px] text-[color:#e3c8bc] top-[224.33px] w-[550.195px]"
                    data-node-id="3285:70"
                  >
                    {pitch}
                  </p>
                  <Benefits />
                  <DesignAction
                    className="absolute bg-[#d61522] content-stretch flex gap-[8px] h-[44px] items-center justify-center left-[44.12px] min-h-[44px] px-[20px] rounded-[999px] top-[355px]"
                    data-node-id="3285:73"
                    data-name="Link"
                  >
                    <p
                      className="[word-break:break-word] font-body font-[700] leading-[20px] not-italic relative shrink-0 text-[15px] text-[color:#fff0dd] whitespace-nowrap"
                      data-node-id="3285:74"
                    >
                      Create game
                    </p>
                  </DesignAction>
                  <DesignAction
                    className="absolute border border-[#9f7779] border-solid content-stretch flex gap-[8px] h-[44px] items-center justify-center left-[192.27px] min-h-[44px] px-[20px] rounded-[999px] top-[355px]"
                    data-node-id="3285:75"
                    data-name="Link"
                  >
                    <p
                      className="[word-break:break-word] font-body font-[700] leading-[20px] not-italic relative shrink-0 text-[15px] text-[color:#fff0dd] whitespace-nowrap"
                      data-node-id="3285:76"
                    >
                      Explore Studio
                    </p>
                  </DesignAction>
                </div>
              </div>
            </div>
            <div
              className="gap-x-[32px] gap-y-[32px] grid grid-cols-[__565.84px_594.16px] grid-rows-[_249.31px] h-[428.5px] py-[89.6px] relative shrink-0 w-full"
              data-node-id="3285:77"
              data-name="Section"
            >
              <div
                className="col-1 content-stretch flex flex-col h-[249.313px] items-start justify-self-stretch relative row-1 self-center shrink-0"
                data-node-id="3285:78"
                data-name="Container"
              >
                <div
                  className="content-stretch flex flex-col items-start relative shrink-0 w-full"
                  data-node-id="3285:79"
                  role="heading"
                  aria-level={2}
                  data-name="Heading 2"
                >
                  <p
                    className="[word-break:break-word] font-display font-[800] font-extrabold leading-[35.328px] relative shrink-0 text-[30.72px] text-[color:#fff0dd] tracking-[-0.3072px] whitespace-nowrap"
                    data-node-id="3285:80"
                  >
                    From APK to Lobby
                  </p>
                </div>
                <div
                  className="content-stretch flex flex-col items-start pt-[20px] relative shrink-0 w-full"
                  data-node-id="3285:117"
                  data-name="Numbered List:margin"
                >
                  <div
                    className="gap-x-[22px] gap-y-[22px] grid grid-cols-[_565.84px] grid-rows-[___50px_50px_50px] relative shrink-0 w-full"
                    data-node-id="3285:82"
                    data-name="Numbered List"
                  >
                    <div
                      className="col-1 content-stretch flex gap-[16px] items-start justify-self-stretch relative row-1 self-stretch shrink-0"
                      data-node-id="3285:84"
                      data-name="List Item"
                    >
                      <div
                        className="relative shrink-0 size-[29px]"
                        data-node-id="3285:85"
                        data-name="Placeholder for Text"
                      />
                      <div
                        className="content-stretch flex flex-col items-start relative shrink-0 w-[167.594px]"
                        data-node-id="3285:86"
                        data-name="Container"
                      >
                        <p
                          className="[word-break:break-word] font-body font-[700] leading-[24px] not-italic relative shrink-0 text-[16px] text-[color:#fff0dd] whitespace-nowrap"
                          data-node-id="3285:87"
                        >
                          Upload
                        </p>
                        <div
                          className="content-stretch flex flex-col h-[26px] items-start pt-[2px] relative shrink-0 w-[167.594px]"
                          data-node-id="3285:89"
                          data-name="Paragraph"
                        >
                          <p
                            className="[word-break:break-word] font-body font-[400] leading-[24px] not-italic relative shrink-0 text-[16px] text-[color:#e3c8bc] whitespace-nowrap"
                            data-node-id="3285:90"
                          >
                            Upload a signed APK.
                          </p>
                        </div>
                      </div>
                    </div>
                    <div
                      className="col-1 content-stretch flex gap-[16px] items-start justify-self-stretch relative row-2 self-stretch shrink-0"
                      data-node-id="3285:94"
                      data-name="List Item"
                    >
                      <div
                        className="relative shrink-0 size-[29px]"
                        data-node-id="3285:95"
                        data-name="Placeholder for Text"
                      />
                      <div
                        className="content-stretch flex flex-col items-start relative shrink-0 w-[308.828px]"
                        data-node-id="3285:96"
                        data-name="Container"
                      >
                        <p
                          className="[word-break:break-word] font-body font-[700] leading-[24px] not-italic relative shrink-0 text-[16px] text-[color:#fff0dd] whitespace-nowrap"
                          data-node-id="3285:97"
                        >
                          Check
                        </p>
                        <div
                          className="content-stretch flex flex-col h-[26px] items-start pt-[2px] relative shrink-0 w-[308.828px]"
                          data-node-id="3285:98"
                          data-name="Paragraph"
                        >
                          <p
                            className="[word-break:break-word] font-body font-[400] leading-[24px] not-italic relative shrink-0 text-[16px] text-[color:#e3c8bc] whitespace-nowrap"
                            data-node-id="3285:99"
                          >
                            We check the build and play your game.
                          </p>
                        </div>
                      </div>
                    </div>
                    <div
                      className="col-1 content-stretch flex gap-[16px] items-start justify-self-stretch relative row-3 self-stretch shrink-0"
                      data-node-id="3285:102"
                      data-name="List Item"
                    >
                      <div
                        className="relative shrink-0 size-[29px]"
                        data-node-id="3285:103"
                        data-name="Placeholder for Text"
                      />
                      <div
                        className="content-stretch flex flex-col items-start relative shrink-0 w-[344.281px]"
                        data-node-id="3285:104"
                        data-name="Container"
                      >
                        <p
                          className="[word-break:break-word] font-body font-[700] leading-[24px] not-italic relative shrink-0 text-[16px] text-[color:#fff0dd] whitespace-nowrap"
                          data-node-id="3285:105"
                        >
                          Publish
                        </p>
                        <div
                          className="content-stretch flex flex-col h-[26px] items-start pt-[2px] relative shrink-0 w-[344.281px]"
                          data-node-id="3285:106"
                          data-name="Paragraph"
                        >
                          <p
                            className="[word-break:break-word] font-body font-[400] leading-[24px] not-italic relative shrink-0 text-[16px] text-[color:#e3c8bc] whitespace-nowrap"
                            data-node-id="3285:107"
                          >
                            Approved releases appear in Azcade Lobby.
                          </p>
                        </div>
                      </div>
                    </div>
                    <div
                      className="absolute bg-[#9f777973] h-[162px] left-[14px] top-[16px] w-px"
                      data-node-id="3285:83"
                      data-name="Text"
                    />
                    <div
                      className="absolute bg-[#190c10] border border-[#9f777973] border-solid grid grid-cols-[_27px] grid-rows-[_27px] left-0 rounded-[14.5px] size-[29px] top-0"
                      data-node-id="3285:110"
                      data-name="Text"
                    >
                      <p
                        className="[word-break:break-word] col-1 font-body font-[700] justify-self-center leading-[13px] not-italic relative row-1 self-center shrink-0 text-[13px] text-[color:#e3c8bc] whitespace-nowrap"
                        data-node-id="3285:111"
                      >
                        1
                      </p>
                    </div>
                    <div
                      className="absolute bg-[#190c10] border border-[#9f777973] border-solid grid grid-cols-[_27px] grid-rows-[_27px] left-0 rounded-[14.5px] size-[29px] top-[72px]"
                      data-node-id="3285:113"
                      data-name="Text"
                    >
                      <p
                        className="[word-break:break-word] col-1 font-body font-[700] justify-self-center leading-[13px] not-italic relative row-1 self-center shrink-0 text-[13px] text-[color:#e3c8bc] whitespace-nowrap"
                        data-node-id="3285:114"
                      >
                        2
                      </p>
                    </div>
                    <div
                      className="absolute bg-[#190c10] border border-[#9f777973] border-solid grid grid-cols-[_27px] grid-rows-[_27px] left-0 rounded-[14.5px] size-[29px] top-[144px]"
                      data-node-id="3285:115"
                      data-name="Text"
                    >
                      <p
                        className="[word-break:break-word] col-1 font-body font-[700] justify-self-center leading-[13px] not-italic relative row-1 self-center shrink-0 text-[13px] text-[color:#e3c8bc] whitespace-nowrap"
                        data-node-id="3285:116"
                      >
                        3
                      </p>
                    </div>
                  </div>
                </div>
              </div>
              <div
                className="col-2 h-[248.891px] justify-self-stretch relative row-1 self-center shrink-0"
                data-node-id="3285:118"
                data-name="APK to Lobby · Arcade publishing flow"
              >
                <div
                  className="absolute h-[248.891px] left-0 overflow-clip top-0 w-[594.157px]"
                  data-node-id="3291:54"
                  data-name="Publishing journey"
                >
                  <div
                    className="absolute h-[249px] left-0 overflow-clip top-[-15px] w-[594px]"
                    data-node-id="3291:2"
                    data-name="Signed cartridge → playtest → Seeker"
                  >
                    <div
                      className="absolute inset-[45.38%_27.27%_49.4%_28.79%]"
                      data-node-id="3291:3"
                      data-name="directional-arrows"
                    >
                      <div className="absolute inset-[-7.69%_-0.38%]">
                        <img
                          alt=""
                          className="block max-w-none size-full"
                          src={imgDirectionalArrows}
                        />
                      </div>
                    </div>
                    <div
                      className="absolute flex inset-[21.78%_71.89%_20.6%_7.39%] items-center justify-center"
                      data-node-id="3291:8"
                      style={{ containerType: "size" }}
                    >
                      <div className="-rotate-8 flex-none h-[hypot(14.7021cqw,89.7187cqh)] w-[hypot(85.2979cqw,-10.2813cqh)]">
                        <div
                          className="relative size-full"
                          data-name="cartridge"
                        >
                          <div className="absolute inset-[-0.77%_-0.94%]">
                            <img
                              alt=""
                              className="block max-w-none size-full"
                              src={imgCartridge}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                    <div
                      className="absolute flex inset-[29.21%_34.5%_23.24%_35.47%] items-center justify-center"
                      data-node-id="3291:21"
                      style={{ containerType: "size" }}
                    >
                      <div className="flex-none h-[hypot(-5.08098cqw,87.4897cqh)] rotate-5 w-[hypot(94.919cqw,12.5103cqh)]">
                        <div className="relative size-full" data-name="gamepad">
                          <div className="absolute inset-[-0.96%_-0.59%]">
                            <img
                              alt=""
                              className="block max-w-none size-full"
                              src={imgGamepad}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                    <div
                      className="absolute flex inset-[13.99%_7.1%_12.93%_72.58%] items-center justify-center"
                      data-node-id="3291:39"
                      style={{ containerType: "size" }}
                    >
                      <div className="flex-none h-[hypot(-19.6009cqw,92.5054cqh)] rotate-8 w-[hypot(80.3991cqw,7.49457cqh)]">
                        <div
                          className="relative size-full"
                          data-name="smartphone"
                        >
                          <div className="absolute inset-[-0.59%_-1.02%]">
                            <img
                              alt=""
                              className="block max-w-none size-full"
                              src={imgSmartphone}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                    <div
                      className="absolute inset-[20.48%_6.57%_23.69%_7.07%]"
                      data-node-id="3291:48"
                      data-name="pixel-sparkles"
                    >
                      <img
                        alt=""
                        className="absolute block inset-0 max-w-none size-full"
                        src={imgPixelSparkles}
                      />
                    </div>
                  </div>
                  <p
                    className="[word-break:break-word] absolute font-body font-[500] leading-[normal] left-[65px] not-italic text-[#f5d9cc] text-[14px] top-[215px] whitespace-nowrap"
                    data-node-id="3291:55"
                  >
                    Signed APK
                  </p>
                  <p
                    className="[word-break:break-word] absolute font-body font-[500] leading-[normal] left-[249px] not-italic text-[#f5d9cc] text-[14px] top-[215px] whitespace-nowrap"
                    data-node-id="3291:56"
                  >
                    Human review
                  </p>
                  <p
                    className="[word-break:break-word] absolute font-body font-[500] leading-[normal] left-[449px] not-italic text-[#f5d9cc] text-[14px] top-[215px] whitespace-nowrap"
                    data-node-id="3291:57"
                  >
                    Live in Lobby
                  </p>
                </div>
              </div>
            </div>
            <div
              className="content-stretch flex flex-col items-start pb-[89.6px] relative shrink-0 w-full"
              data-node-id="3285:162"
              data-name="Section"
            >
              <div
                className="content-stretch flex flex-col items-start relative shrink-0 w-full"
                data-node-id="3285:163"
                data-name="Container"
              >
                <DesignAction
                  className="content-stretch flex gap-[6px] items-center relative shrink-0 w-full"
                  data-node-id="3285:165"
                  data-name="Link"
                >
                  <div
                    className="content-stretch flex flex-col items-start relative shrink-0"
                    data-node-id="3285:166"
                    role="heading"
                    aria-level={2}
                    data-name="Heading 2"
                  >
                    <p
                      className="[word-break:break-word] font-body font-[700] leading-[28px] not-italic relative shrink-0 text-[22px] text-[color:#fff0dd] tracking-[-0.11px] whitespace-nowrap"
                      data-node-id="3285:167"
                    >
                      Listing examples
                    </p>
                  </div>
                  <div
                    className="relative shrink-0 size-[20px]"
                    data-node-id="3285:169"
                    data-name="Icon"
                  >
                    <img
                      alt=""
                      className="absolute block inset-0 max-w-none size-full"
                      src={imgIcon}
                    />
                  </div>
                </DesignAction>
                <div
                  className="content-stretch flex flex-col h-[18px] items-start overflow-clip relative shrink-0 w-full"
                  data-node-id="3285:171"
                  data-name="Container"
                >
                  <p
                    className="[word-break:break-word] font-body font-[400] leading-[18px] not-italic relative shrink-0 text-[13px] text-[color:#e3c8bc] whitespace-nowrap"
                    data-node-id="3285:172"
                  >
                    How approved games look in Azcade Lobby. Use them to pick
                    key art that still reads at card size.
                  </p>
                </div>
              </div>
              <GameShelf />
            </div>
            <div
              className="border-[#28151b] border-solid border-t content-stretch flex flex-col items-start pt-[89.6px] relative shrink-0 w-full"
              data-node-id="3285:263"
              data-name="Container"
            >
              <div
                className="gap-x-[32px] gap-y-[32px] grid grid-cols-[__632.72px_527.28px] grid-rows-[_1488px] py-[28px] relative shrink-0 w-full"
                data-node-id="3285:264"
                data-name="Section - How a game reaches players"
              >
                <div
                  className="col-1 content-stretch flex flex-col h-[474.531px] items-start justify-self-stretch relative row-1 self-start shrink-0"
                  data-node-id="3285:265"
                  data-name="Container"
                >
                  <div
                    className="h-[474.531px] overflow-clip relative rounded-[24px] shrink-0 w-full"
                    data-node-id="3285:266"
                    style={{
                      backgroundImage:
                        "url(\"data:image/svg+xml;utf8,<svg viewBox='0 0 632.72 474.53' xmlns='http://www.w3.org/2000/svg' preserveAspectRatio='none'><rect x='0' y='0' height='100%' width='100%' fill='url(%23grad)' opacity='1'/><defs><radialGradient id='grad' gradientUnits='userSpaceOnUse' cx='0' cy='0' r='10' gradientTransform='matrix(0 -28.472 -44.29 0 316.36 260.99)'><stop stop-color='rgba(40,21,27,1)' offset='0'/><stop stop-color='rgba(25,12,16,1)' offset='1'/></radialGradient></defs></svg>\")",
                    }}
                    data-name="Container"
                  >
                    <div
                      className="absolute h-[475px] left-[-0.14px] top-[-0.23px] w-[633px]"
                      data-node-id="3285:267"
                      data-name="Image (A game going from build, to review, to a player's phone)"
                    >
                      <img
                        alt=""
                        className="absolute inset-0 max-w-none object-cover pointer-events-none size-full"
                        src={imgImageAGameGoingFromBuildToReviewToAPlayersPhone}
                      />
                    </div>
                  </div>
                </div>
                <div
                  className="col-2 content-stretch flex flex-col h-[1488px] items-start justify-self-stretch pl-[56px] relative row-1 self-start shrink-0"
                  ref={journey}
                  data-node-id="3285:268"
                  data-name="Container"
                >
                  <div
                    className="absolute bg-[#fff0dd24] h-[992px] left-[15px] rounded-[1px] top-[248px] w-[2px]"
                    data-node-id="3285:269"
                    data-name="Container"
                  />
                  <div
                    className="content-stretch flex flex-col gap-[8px] h-[496px] items-start justify-center min-h-[496px] relative shrink-0 w-full"
                    data-journey-step="build"
                    data-node-id="3285:270"
                    data-name="Container"
                  >
                    <div
                      className="content-stretch flex flex-col items-start relative shrink-0 w-full"
                      data-node-id="3285:274"
                      data-name="Container"
                    >
                      <p
                        className="[word-break:break-word] font-body font-[700] leading-[22px] not-italic relative shrink-0 text-[12px] text-[color:#e3c8bc] tracking-[0.96px] uppercase whitespace-nowrap"
                        data-node-id="3285:275"
                      >
                        01 · Build
                      </p>
                    </div>
                    <div
                      className="content-stretch flex flex-col h-[91px] items-start pt-[8px] relative shrink-0 w-full"
                      data-node-id="3285:276"
                      role="heading"
                      aria-level={2}
                      data-name="Heading 2"
                    >
                      <p
                        className="[word-break:break-word] font-display font-[800] font-extrabold leading-[41.472px] relative shrink-0 text-[38.4px] text-[color:#fff0dd] tracking-[-0.192px] w-[471.281px]"
                        data-node-id="3285:277"
                      >
                        Bring your Unity or Godot build
                      </p>
                    </div>
                    <div
                      className="content-stretch flex flex-col items-start max-w-[440px] relative shrink-0 w-full"
                      data-node-id="3285:279"
                      data-name="Paragraph"
                    >
                      <p
                        className="[word-break:break-word] font-body font-[400] leading-[22px] not-italic relative shrink-0 text-[15px] text-[color:#e3c8bc] w-[440px]"
                        data-node-id="3285:280"
                      >
                        Export a signed Android APK, up to 512 MiB. No Web3 code
                        and no SDK needed to submit.
                      </p>
                    </div>
                    <div
                      className="absolute bg-[#190c10] border border-[#fff0dd38] border-solid grid grid-cols-[_30px] grid-rows-[_30px] left-[-56px] rounded-[16px] size-[32px] top-[232px]"
                      data-node-id="3285:271"
                      data-name="Text"
                    >
                      <p
                        className="[word-break:break-word] col-1 font-code font-[700] font-bold justify-self-center leading-[13px] relative row-1 self-center shrink-0 text-[13px] text-[color:#e3c8bc] whitespace-nowrap"
                        data-node-id="3285:272"
                      >
                        1
                      </p>
                    </div>
                  </div>
                  <div
                    className="content-stretch flex flex-col gap-[8px] h-[496px] items-start justify-center min-h-[496px] relative shrink-0 w-full"
                    data-journey-step="review"
                    data-node-id="3285:282"
                    data-name="Container"
                  >
                    <div
                      className="content-stretch flex flex-col items-start relative shrink-0 w-full"
                      data-node-id="3285:285"
                      data-name="Container"
                    >
                      <p
                        className="[word-break:break-word] font-body font-[700] leading-[22px] not-italic relative shrink-0 text-[12px] text-[color:#e3c8bc] tracking-[0.96px] uppercase whitespace-nowrap"
                        data-node-id="3285:286"
                      >
                        02 · Review
                      </p>
                    </div>
                    <div
                      className="content-stretch flex flex-col h-[91px] items-start pt-[8px] relative shrink-0 w-full"
                      data-node-id="3285:287"
                      role="heading"
                      aria-level={2}
                      data-name="Heading 2"
                    >
                      <p
                        className="[word-break:break-word] font-display font-[800] font-extrabold leading-[41.472px] relative shrink-0 text-[38.4px] text-[color:#fff0dd] tracking-[-0.192px] w-[471.281px]"
                        data-node-id="3285:288"
                      >
                        Checked by a person
                      </p>
                    </div>
                    <div
                      className="content-stretch flex flex-col items-start max-w-[440px] relative shrink-0 w-full"
                      data-node-id="3285:289"
                      data-name="Paragraph"
                    >
                      <p
                        className="[word-break:break-word] font-body font-[400] leading-[22px] not-italic relative shrink-0 text-[15px] text-[color:#e3c8bc] w-[440px]"
                        data-node-id="3285:290"
                      >
                        We test it on a real phone before it goes live. If
                        changes are needed, you get a written reason.
                      </p>
                    </div>
                    <div
                      className="absolute bg-[#190c10] border border-[#fff0dd38] border-solid grid grid-cols-[_30px] grid-rows-[_30px] left-[-56px] rounded-[16px] size-[32px] top-[232px]"
                      data-node-id="3285:283"
                      data-name="Text"
                    >
                      <p
                        className="[word-break:break-word] col-1 font-code font-[700] font-bold justify-self-center leading-[13px] relative row-1 self-center shrink-0 text-[13px] text-[color:#e3c8bc] whitespace-nowrap"
                        data-node-id="3285:284"
                      >
                        2
                      </p>
                    </div>
                  </div>
                  <div
                    className="content-stretch flex flex-col gap-[8px] h-[496px] items-start justify-center min-h-[496px] relative shrink-0 w-full"
                    data-journey-step="play"
                    data-node-id="3285:292"
                    data-name="Container"
                  >
                    <div
                      className="content-stretch flex flex-col items-start relative shrink-0 w-full"
                      data-node-id="3285:295"
                      data-name="Container"
                    >
                      <p
                        className="[word-break:break-word] font-body font-[700] leading-[22px] not-italic relative shrink-0 text-[12px] text-[color:#e3c8bc] tracking-[0.96px] uppercase whitespace-nowrap"
                        data-node-id="3285:296"
                      >
                        03 · Play
                      </p>
                    </div>
                    <div
                      className="content-stretch flex flex-col h-[50px] items-start pt-[8px] relative shrink-0 w-[471.281px]"
                      data-node-id="3285:297"
                      role="heading"
                      aria-level={2}
                      data-name="Heading 2"
                    >
                      <p
                        className="[word-break:break-word] font-display font-[900] font-black leading-[0] relative shrink-0 text-[0px] text-[color:#fff0dd] tracking-[-0.192px] whitespace-nowrap"
                        data-node-id="3285:298"
                      >
                        <span className="leading-[41.472px] text-[38.4px]">
                          Join the Lobby
                        </span>
                      </p>
                    </div>
                    <p className="text-[15px] leading-[22px] text-[#e3c8bc] max-w-[435px]">
                      <DeviceSource />
                    </p>
                    <div
                      className="content-stretch flex flex-col items-start pt-[8px] relative shrink-0"
                      data-node-id="3285:306"
                      data-name="Link:margin"
                    >
                      <DesignAction
                        className="bg-[#d61522] content-stretch flex gap-[8px] items-center justify-center min-h-[44px] px-[20px] relative rounded-[999px] shrink-0"
                        data-node-id="3285:303"
                        data-name="Link"
                      >
                        <p
                          className="[word-break:break-word] font-body font-[700] leading-[20px] not-italic relative shrink-0 text-[15px] text-[color:#fff0dd] whitespace-nowrap"
                          data-node-id="3285:304"
                        >
                          Start publishing
                        </p>
                      </DesignAction>
                    </div>
                    <div
                      className="absolute bg-[#190c10] border border-[#fff0dd38] border-solid grid grid-cols-[_30px] grid-rows-[_30px] left-[-56px] rounded-[16px] size-[32px] top-[232px]"
                      data-node-id="3285:293"
                      data-name="Text"
                    >
                      <p
                        className="[word-break:break-word] col-1 font-code font-[700] font-bold justify-self-center leading-[13px] relative row-1 self-center shrink-0 text-[13px] text-[color:#e3c8bc] whitespace-nowrap"
                        data-node-id="3285:294"
                      >
                        3
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <Tour />
            <div
              className="content-stretch flex flex-col gap-[16px] items-start pb-[44px] pt-[40px] relative shrink-0 w-full"
              id="pricing"
              data-node-id="3294:2"
              data-name="Publishing essentials · Pricing, tools, releases & FAQ"
            >
              <div
                className="content-stretch flex gap-[16px] h-[274px] items-start relative shrink-0"
                data-node-id="3294:3"
                data-name="Plans and developer tools"
              >
                <div
                  className="bg-[#28151b] h-[274px] relative rounded-[20px] shrink-0 w-[744px]"
                  data-node-id="3294:4"
                  data-name="Pricing"
                >
                  <p
                    className="[word-break:break-word] absolute font-body font-[700] leading-[28px] left-[24px] not-italic text-[22px] text-[color:#fff0dd] top-[21px] whitespace-nowrap"
                    data-node-id="3294:6"
                  >
                    Pricing
                  </p>
                  <p
                    className="[word-break:break-word] absolute font-body font-[700] leading-[26px] left-[634px] not-italic text-[#66e0ac] text-[16px] top-[22px] whitespace-nowrap"
                    data-node-id="3294:7"
                  >
                    $0 upfront
                  </p>
                  <p
                    className="[word-break:break-word] absolute font-body font-[400] leading-[20px] left-[24px] not-italic text-[14px] text-[color:#e3c8bc] top-[56px] whitespace-nowrap"
                    data-node-id="3294:8"
                  >
                    Season 0 is free, with no revenue share. No Stripe account
                    or US company needed.
                  </p>
                  <div
                    className="absolute bg-[#4a3036] h-px left-[24px] top-[92px] w-[696px]"
                    data-node-id="3294:9"
                    data-name="Divider"
                  />
                  <p
                    className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-[24px] not-italic text-[14px] text-[color:#fff0dd] top-[108px] whitespace-nowrap"
                    data-node-id="3294:10"
                  >
                    After Season 0
                  </p>
                  <p
                    className="[word-break:break-word] absolute font-body font-[400] leading-[20px] left-[423px] not-italic text-[13px] text-[color:#e3c8bc] top-[108px] whitespace-nowrap"
                    data-node-id="3294:11"
                  >
                    Planned checkout in USDC or SOL.
                  </p>
                  <div
                    className="[word-break:break-word] absolute h-[103px] left-[24px] not-italic top-[148px] w-[336px]"
                    data-node-id="3294:13"
                    data-name="Standard"
                  >
                    <p
                      className="absolute font-body font-[700] leading-[23px] left-0 text-[17px] text-[color:#fff0dd] top-0 whitespace-nowrap"
                      data-node-id="3294:14"
                    >
                      Standard
                    </p>
                    <p
                      className="absolute font-body font-[600] leading-[23px] left-0 text-[#66e0ac] text-[16px] top-[29px] whitespace-nowrap"
                      data-node-id="3294:15"
                    >
                      You keep 85%
                    </p>
                    <p
                      className="absolute font-body font-[400] leading-[20px] left-[121px] text-[14px] text-[color:#e3c8bc] top-[31px] whitespace-pre"
                      data-node-id="3294:16"
                    >{`·  AZCADE 15%`}</p>
                    <p
                      className="absolute font-body font-[400] leading-[18px] left-0 text-[13px] text-[color:#e3c8bc] top-[61px] w-[335px]"
                      data-node-id="3294:17"
                    >
                      APK hosting, distribution and checkout.
                    </p>
                  </div>
                  <div
                    className="[word-break:break-word] absolute h-[103px] left-[384px] not-italic top-[148px] w-[336px]"
                    data-node-id="3294:18"
                    data-name="Full-Service"
                  >
                    <p
                      className="absolute font-body font-[700] leading-[23px] left-0 text-[17px] text-[color:#fff0dd] top-0 whitespace-nowrap"
                      data-node-id="3294:19"
                    >
                      Full-Service
                    </p>
                    <p
                      className="absolute font-body font-[600] leading-[23px] left-0 text-[#66e0ac] text-[16px] top-[29px] whitespace-nowrap"
                      data-node-id="3294:20"
                    >
                      You keep 70%
                    </p>
                    <p
                      className="absolute font-body font-[400] leading-[20px] left-[120px] text-[14px] text-[color:#e3c8bc] top-[31px] whitespace-pre"
                      data-node-id="3294:21"
                    >{`·  AZCADE 30%`}</p>
                    <p
                      className="absolute font-body font-[400] leading-[18px] left-0 text-[13px] text-[color:#e3c8bc] top-[61px] w-[335px]"
                      data-node-id="3294:22"
                    >
                      Adds marketing, Game Drops, infrastructure and hub
                      support.
                    </p>
                  </div>
                  <div
                    className="absolute bg-[#4a3036] h-[98px] left-[371px] top-[148px] w-px"
                    data-node-id="3294:23"
                    data-name="Divider"
                  />
                </div>
                <div
                  className="bg-[#28151b] h-[274px] relative rounded-[20px] shrink-0 w-[432px]"
                  data-node-id="3294:5"
                  data-name="Builder tools"
                >
                  <p
                    className="[word-break:break-word] absolute font-body font-[700] leading-[28px] left-[24px] not-italic text-[22px] text-[color:#fff0dd] top-[21px] whitespace-nowrap"
                    data-node-id="3294:24"
                  >
                    Builder tools
                  </p>
                  <p
                    className="[word-break:break-word] absolute font-body font-[400] leading-[20px] left-[24px] not-italic text-[14px] text-[color:#e3c8bc] top-[56px] w-[386px]"
                    data-node-id="3294:25"
                  >
                    Optional integrations for publishing from your editor.
                  </p>
                  <div
                    className="absolute bg-[#4a3036] h-px left-[24px] top-[104px] w-[384px]"
                    data-node-id="3294:26"
                    data-name="Divider"
                  />
                  <div
                    className="absolute left-[24px] size-[24px] top-[118px]"
                    data-node-id="3294:27"
                    data-name="Icon"
                  >
                    <img
                      alt=""
                      className="absolute block inset-0 max-w-none size-full"
                      src={imgIcon1}
                    />
                  </div>
                  <p
                    className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-[58px] not-italic text-[15px] text-[color:#fff0dd] top-[120px] whitespace-nowrap"
                    data-node-id="3294:30"
                  >
                    In-game SDK
                  </p>
                  <p
                    className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-[309px] not-italic text-[#66e0ac] text-[13px] top-[120px] whitespace-nowrap"
                    data-node-id="3294:31"
                  >
                    In development
                  </p>
                  <div
                    className="absolute bg-[#4a3036] h-px left-[24px] top-[156px] w-[384px]"
                    data-node-id="3294:32"
                    data-name="Divider"
                  />
                  <div
                    className="absolute left-[24px] size-[24px] top-[170px]"
                    data-node-id="3294:33"
                    data-name="Icon"
                  >
                    <img
                      alt=""
                      className="absolute block inset-0 max-w-none size-full"
                      src={imgIcon2}
                    />
                  </div>
                  <p
                    className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-[58px] not-italic text-[15px] text-[color:#fff0dd] top-[172px] whitespace-nowrap"
                    data-node-id="3294:35"
                  >
                    CLI and MCP server
                  </p>
                  <p
                    className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-[355px] not-italic text-[#f1bf7e] text-[13px] top-[172px] whitespace-nowrap"
                    data-node-id="3294:36"
                  >
                    Planned
                  </p>
                  <div
                    className="absolute bg-[#4a3036] h-px left-[24px] top-[208px] w-[384px]"
                    data-node-id="3294:37"
                    data-name="Divider"
                  />
                  <div
                    className="absolute left-[24px] size-[24px] top-[222px]"
                    data-node-id="3294:38"
                    data-name="Icon"
                  >
                    <img
                      alt=""
                      className="absolute block inset-0 max-w-none size-full"
                      src={imgIcon3}
                    />
                  </div>
                  <p
                    className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-[58px] not-italic text-[15px] text-[color:#fff0dd] top-[224px] whitespace-nowrap"
                    data-node-id="3294:43"
                  >
                    Unity and Godot plugins
                  </p>
                  <p
                    className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-[372px] not-italic text-[13px] text-[color:#e3c8bc] top-[224px] whitespace-nowrap"
                    data-node-id="3294:44"
                  >
                    Later
                  </p>
                </div>
              </div>
              <div
                className="bg-[#28151b] h-[260px] relative rounded-[20px] shrink-0 w-[1192px]"
                data-node-id="3294:45"
                data-name="Updates and common questions"
              >
                <p
                  className="[word-break:break-word] absolute font-body font-[700] leading-[28px] left-[24px] not-italic text-[22px] text-[color:#fff0dd] top-[21px] whitespace-nowrap"
                  data-node-id="3294:46"
                >
                  Your game stays live
                </p>
                <p
                  className="[word-break:break-word] absolute font-body font-[400] leading-[20px] left-[24px] not-italic text-[14px] text-[color:#e3c8bc] top-[57px] w-[490px]"
                  data-node-id="3294:47"
                >
                  Players keep the current version until the update is approved.
                </p>
                <div
                  className="absolute bg-[#4a3036] h-[212px] left-[548px] top-[24px] w-px"
                  data-node-id="3294:48"
                  data-name="Divider"
                />
                <div
                  className="absolute h-[85px] left-[24px] top-[106px] w-[500px]"
                  data-node-id="3294:49"
                  data-name="Release timeline"
                >
                  <p
                    className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-0 not-italic text-[14px] text-[color:#fff0dd] top-[6px] whitespace-nowrap"
                    data-node-id="3294:50"
                  >
                    Players
                  </p>
                  <p
                    className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-0 not-italic text-[14px] text-[color:#fff0dd] top-[48px] whitespace-nowrap"
                    data-node-id="3294:51"
                  >
                    Review
                  </p>
                  <div
                    className="absolute bg-[#203b34] h-[34px] left-[84px] rounded-[7px] top-0 w-[270px]"
                    data-node-id="3294:52"
                    data-name="v1.2 live"
                  >
                    <p
                      className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-[12px] not-italic text-[#66e0ac] text-[13px] top-[7px] whitespace-nowrap"
                      data-node-id="3294:53"
                    >
                      v1.2 live
                    </p>
                  </div>
                  <div
                    className="absolute bg-[#235140] h-[34px] left-[358px] rounded-[7px] top-0 w-[142px]"
                    data-node-id="3294:54"
                    data-name="v1.3 live"
                  >
                    <p
                      className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-[12px] not-italic text-[#a1f6cf] text-[13px] top-[7px] whitespace-nowrap"
                      data-node-id="3294:55"
                    >
                      v1.3 live
                    </p>
                  </div>
                  <div
                    className="absolute bg-[#483127] h-[34px] left-[144px] rounded-[7px] top-[42px] w-[210px]"
                    data-node-id="3294:56"
                    data-name="v1.3 in review"
                  >
                    <p
                      className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-[12px] not-italic text-[#f1bf7e] text-[13px] top-[7px] whitespace-nowrap"
                      data-node-id="3294:57"
                    >
                      v1.3 in review
                    </p>
                  </div>
                </div>
                <p
                  className="[word-break:break-word] absolute font-body font-[400] leading-[20px] left-[24px] not-italic text-[13px] text-[color:#e3c8bc] top-[210px] whitespace-nowrap"
                  data-node-id="3294:58"
                >
                  You can withdraw a submission or appeal a decision.
                </p>
                <p
                  className="[word-break:break-word] absolute font-body font-[700] leading-[28px] left-[576px] not-italic text-[22px] text-[color:#fff0dd] top-[21px] whitespace-nowrap"
                  id="faq"
                  data-node-id="3294:59"
                >
                  FAQ
                </p>
                <p
                  className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-[576px] not-italic text-[15px] text-[color:#fff0dd] top-[65px] whitespace-nowrap"
                  data-node-id="3294:60"
                >
                  Who owns my game?
                </p>
                <p
                  className="[word-break:break-word] absolute font-body font-[400] leading-[20px] left-[576px] not-italic text-[14px] text-[color:#e3c8bc] top-[88px] w-[592px]"
                  data-node-id="3294:61"
                >
                  You keep ownership and full credit.
                </p>
                <div
                  className="absolute bg-[#4a3036] h-px left-[576px] top-[117px] w-[592px]"
                  data-node-id="3294:62"
                  data-name="Divider"
                />
                <p
                  className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-[576px] not-italic text-[15px] text-[color:#fff0dd] top-[128px] whitespace-nowrap"
                  data-node-id="3294:63"
                >
                  What happens while an update is in review?
                </p>
                <p
                  className="[word-break:break-word] absolute font-body font-[400] leading-[20px] left-[576px] not-italic text-[14px] text-[color:#e3c8bc] top-[151px] w-[592px]"
                  data-node-id="3294:64"
                >
                  The current version stays live. You can withdraw the update or
                  appeal a decision.
                </p>
                <div
                  className="absolute bg-[#4a3036] h-px left-[576px] top-[180px] w-[592px]"
                  data-node-id="3294:65"
                  data-name="Divider"
                />
                <p
                  className="[word-break:break-word] absolute font-body font-[600] leading-[20px] left-[576px] not-italic text-[15px] text-[color:#fff0dd] top-[191px] whitespace-nowrap"
                  data-node-id="3294:66"
                >
                  Is this the Solana dApp Store?
                </p>
                <p
                  className="[word-break:break-word] absolute font-body font-[400] leading-[20px] left-[576px] not-italic text-[14px] text-[color:#e3c8bc] top-[214px] w-[592px]"
                  data-node-id="3294:67"
                >
                  No. Approval lists your game in the AZCADE catalog and Azcade
                  Lobby.
                </p>
              </div>
            </div>
            <Publishing />
          </main>
        </div>
      </div>
    </div>
  );
}
