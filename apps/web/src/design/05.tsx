import { useStore } from "../state/store";
import { GameTable } from "../features/GameTable";
import { DesignAction, DesignField } from "../components/DesignControls";
const imgImageAzcade = "/assets/b60b3ec4979d9868.png";
const imgIcon = "/assets/180ae70fcba28d14.svg";
const imgIcon1 = "/assets/ed7d959edbf3f4d9.svg";
const imgIcon2 = "/assets/d46a6ec1a1ba622f.svg";
const imgIcon3 = "/assets/f73345ab0d3da213.svg";
const imgIcon4 = "/assets/8879e0c544fa60f0.svg";

export default function Component05Dashboard() {
  const records = useStore((s) => s.games);
  return (
    <div
      className="bg-[#0e1014] content-stretch flex flex-col items-start relative size-full"
      data-node-id="3270:6052"
      data-name="05 Dashboard"
    >
      <div
        className="grid grid-cols-[__232px_1048px] grid-rows-[_800px] h-[800px] min-h-[800px] relative shrink-0 w-[1280px]"
        data-node-id="3270:6055"
        data-name="Body"
      >
        <aside
          className="bg-[#0e1014] border-[#2b3039] border-r border-solid col-1 content-stretch flex flex-col gap-[4px] h-[800px] items-start justify-self-stretch px-[14px] py-[20px] relative row-1 self-start shrink-0"
          data-node-id="3270:6056"
          data-name="Sidebar - Studio"
        >
          <DesignAction
            className="content-stretch flex gap-[12px] h-[38px] items-center pb-[18px] px-[8px] relative shrink-0 w-[203px]"
            data-node-id="3270:6057"
            data-name="Link"
          >
            <div
              className="h-[16px] relative shrink-0 w-[87.109px]"
              data-node-id="3270:6058"
              data-name="Image (AZCADE)"
            >
              <img
                alt=""
                className="absolute inset-0 max-w-none object-cover pointer-events-none size-full"
                src={imgImageAzcade}
              />
            </div>
            <div
              className="content-stretch flex flex-col items-start relative rounded-[999px] shrink-0"
              data-node-id="3270:6059"
              data-name="Text"
            >
              <p
                className="[word-break:break-word] font-body font-[500] leading-[20px] not-italic relative shrink-0 text-[#a6afbd] text-[14px] whitespace-nowrap"
                data-node-id="3270:6060"
              >
                Studio
              </p>
            </div>
          </DesignAction>
          <nav
            className="gap-x-[2px] gap-y-[2px] grid grid-cols-[_203px] grid-rows-[____42px_42px_64px_42px] relative shrink-0 w-full"
            data-node-id="3270:6062"
            data-name="Navigation"
          >
            <DesignAction
              className="bg-[#15181e] col-1 content-stretch flex gap-[12px] items-center justify-self-stretch px-[12px] py-[10px] relative rounded-[12px] row-1 self-stretch shrink-0"
              data-node-id="3270:6063"
              data-name="Link"
            >
              <div
                className="relative shrink-0 size-[20px]"
                data-node-id="3270:6064"
                data-name="Icon"
              >
                <img
                  alt=""
                  className="absolute block inset-0 max-w-none size-full"
                  src={imgIcon}
                />
              </div>
              <div
                className="content-stretch flex flex-col items-start relative shrink-0"
                data-node-id="3270:6067"
                data-name="Text"
              >
                <p
                  className="[word-break:break-word] font-body font-[500] leading-[22px] not-italic relative shrink-0 text-[#f4f5f7] text-[15px] whitespace-nowrap"
                  data-node-id="3270:6068"
                >
                  Dashboard
                </p>
              </div>
            </DesignAction>
            <DesignAction
              className="col-1 content-stretch flex gap-[12px] items-center justify-self-stretch px-[12px] py-[10px] relative rounded-[12px] row-2 self-stretch shrink-0"
              data-node-id="3270:6070"
              data-name="Link"
            >
              <div
                className="relative shrink-0 size-[20px]"
                data-node-id="3270:6071"
                data-name="Icon"
              >
                <img
                  alt=""
                  className="absolute block inset-0 max-w-none size-full"
                  src={imgIcon1}
                />
              </div>
              <div
                className="content-stretch flex flex-col items-start relative shrink-0"
                data-node-id="3270:6076"
                data-name="Text"
              >
                <p
                  className="[word-break:break-word] font-body font-[500] leading-[22px] not-italic relative shrink-0 text-[#a6afbd] text-[15px] whitespace-nowrap"
                  data-node-id="3270:6077"
                >
                  Games
                </p>
              </div>
              <div
                className="content-stretch flex flex-[1_0_0] items-start justify-end min-w-px relative"
                data-node-id="3270:6081"
                data-name="Text:align"
              >
                <div
                  className="bg-[#20242c] content-stretch flex flex-col items-start px-[8px] py-px relative rounded-[999px] shrink-0"
                  data-node-id="3270:6078"
                  data-name="Text"
                >
                  <p
                    className="[word-break:break-word] font-body font-[700] leading-[18px] not-italic relative shrink-0 text-[#a6afbd] text-[13px] whitespace-nowrap"
                    data-node-id="3270:6079"
                  >
                    {records.length}
                  </p>
                </div>
              </div>
            </DesignAction>
            <DesignAction
              className="col-1 content-stretch flex gap-[12px] items-center justify-self-stretch px-[12px] py-[10px] relative rounded-[12px] row-3 self-stretch shrink-0"
              data-node-id="3270:6082"
              data-name="Link"
            >
              <div
                className="relative shrink-0 size-[20px]"
                data-node-id="3270:6083"
                data-name="Icon"
              >
                <img
                  alt=""
                  className="absolute block inset-0 max-w-none size-full"
                  src={imgIcon2}
                />
              </div>
              <div
                className="content-stretch flex flex-col items-start relative shrink-0"
                data-node-id="3270:6086"
                data-name="Text"
              >
                <p
                  className="[word-break:break-word] font-body font-[500] leading-[22px] not-italic relative shrink-0 text-[#a6afbd] text-[15px] w-[147px]"
                  data-node-id="3270:6087"
                >{`Analytics & payouts`}</p>
              </div>
            </DesignAction>
            <DesignAction
              className="col-1 content-stretch flex gap-[12px] items-center justify-self-stretch px-[12px] py-[10px] relative rounded-[12px] row-4 self-stretch shrink-0"
              data-node-id="3270:6088"
              data-name="Link"
            >
              <div
                className="relative shrink-0 size-[20px]"
                data-node-id="3270:6089"
                data-name="Icon"
              >
                <img
                  alt=""
                  className="absolute block inset-0 max-w-none size-full"
                  src={imgIcon3}
                />
              </div>
              <div
                className="content-stretch flex flex-col items-start relative shrink-0"
                data-node-id="3270:6091"
                data-name="Text"
              >
                <p
                  className="[word-break:break-word] font-body font-[500] leading-[22px] not-italic relative shrink-0 text-[#a6afbd] text-[15px] whitespace-nowrap"
                  data-node-id="3270:6092"
                >
                  Builder tools
                </p>
              </div>
            </DesignAction>
          </nav>
          <div
            className="content-stretch flex flex-[1_0_0] flex-col gap-[10px] items-start justify-end min-h-px relative w-full"
            data-node-id="3270:6115"
            data-name="Help and account"
          >
            <DesignAction
              className="content-stretch flex gap-[12px] h-[42px] items-center px-[12px] py-[10px] relative rounded-[12px] shrink-0 w-full"
              data-node-id="3270:6093"
              data-name="Help · Publishing guide"
            >
              <div
                className="relative shrink-0 size-[20px]"
                data-node-id="3270:6094"
                data-name="Icon"
              >
                <img
                  alt=""
                  className="absolute block inset-0 max-w-none size-full"
                  src={imgIcon4}
                />
              </div>
              <div
                className="content-stretch flex flex-col items-start relative shrink-0"
                data-node-id="3270:6097"
                data-name="Text"
              >
                <p
                  className="[word-break:break-word] font-body font-[500] leading-[22px] not-italic relative shrink-0 text-[#a6afbd] text-[15px] whitespace-nowrap"
                  data-node-id="3270:6098"
                >
                  Publishing guide
                </p>
              </div>
            </DesignAction>
            <div
              className="border-[#2b3039] border-solid border-t h-[93px] relative shrink-0 w-full"
              data-node-id="3270:6099"
              data-name="Container"
            >
              <DesignAction
                className="absolute content-stretch flex flex-col h-[22px] items-start left-0 top-[14px] w-[203px]"
                data-node-id="3270:6100"
                data-name="Link"
              >
                <p
                  className="[word-break:break-word] font-body font-[400] font-normal leading-[22px] relative shrink-0 text-[#f38680] text-[13px] whitespace-nowrap"
                  data-node-id="3270:6101"
                  style={{ fontVariationSettings: '"CTGR" 0, "wdth" 100' }}
                >
                  ← View the store
                </p>
              </DesignAction>
              <DesignAction
                className="absolute content-stretch flex gap-[10px] items-center left-[-6px] p-[6px] rounded-[12px] top-[40px] w-[215px]"
                data-node-id="3270:6103"
                data-name="Link"
              >
                <div
                  className="bg-[#f35b52] grid grid-cols-[_32px] grid-rows-[_32px] relative rounded-[16px] shrink-0 size-[32px]"
                  data-node-id="3270:6104"
                  data-name="Text"
                >
                  <p
                    className="[word-break:break-word] col-1 font-body font-[800] justify-self-center leading-[22px] not-italic relative row-1 self-center shrink-0 text-[15px] text-[color:#200b10] whitespace-nowrap"
                    data-node-id="3270:6105"
                  >
                    M
                  </p>
                </div>
                <div
                  className="content-stretch flex flex-col items-start relative shrink-0 w-[155.547px]"
                  data-node-id="3270:6107"
                  data-name="Container"
                >
                  <p
                    className="[word-break:break-word] font-body font-[700] leading-[22px] not-italic relative shrink-0 text-[#f4f5f7] text-[12px] tracking-[-1%] w-full"
                    data-node-id="3270:6108"
                  >
                    maker@studio.example
                  </p>
                  <div
                    className="content-stretch flex flex-col h-[18px] items-start overflow-clip relative shrink-0 w-full"
                    data-node-id="3270:6110"
                    data-name="Container"
                  >
                    <p
                      className="[word-break:break-word] font-body font-[400] leading-[18px] not-italic relative shrink-0 text-[#a6afbd] text-[13px] whitespace-nowrap"
                      data-node-id="3270:6111"
                    >
                      Developer
                    </p>
                  </div>
                </div>
              </DesignAction>
            </div>
          </div>
        </aside>
        <div
          className="col-2 content-stretch flex flex-col items-start justify-self-stretch relative row-1 self-stretch shrink-0"
          data-node-id="3270:6116"
          data-name="Container"
        >
          <main
            className="content-stretch flex flex-col items-start max-w-[1180px] pb-[64px] pt-[32px] px-[32px] relative shrink-0 w-full"
            data-node-id="3270:6117"
            data-name="Main Content"
          >
            <div
              className="content-stretch flex items-start justify-between relative shrink-0 w-full"
              data-node-id="3270:6118"
              data-name="Container"
            >
              <div
                className="content-stretch flex flex-col items-start relative shrink-0"
                data-node-id="3270:6119"
                role="heading"
                aria-level={1}
                data-name="Heading 1"
              >
                <p
                  className="[word-break:break-word] font-body font-[600] leading-[32px] not-italic relative shrink-0 text-[#f4f5f7] text-[24px] whitespace-nowrap"
                  data-node-id="3270:6121"
                >
                  Your games
                </p>
              </div>
              <DesignAction
                className="border border-[#53575f] border-solid content-stretch flex gap-[8px] items-center justify-center min-h-[44px] px-[20px] relative rounded-[999px] shrink-0"
                data-node-id="3270:6123"
                data-name="Link"
              >
                <p
                  className="[word-break:break-word] font-body font-[600] leading-[20px] not-italic relative shrink-0 text-[#f4f5f7] text-[14px] whitespace-nowrap"
                  data-node-id="3270:6124"
                >
                  Create game
                </p>
              </DesignAction>
            </div>
            <div
              className="content-stretch flex flex-col items-center pt-[24px] relative shrink-0 w-full"
              data-node-id="3270:6265"
              data-name="Container:margin"
            >
              <div
                className="bg-[#ff9a3d12] border border-[#8a603b] border-solid content-stretch flex items-center justify-between px-[16px] py-[14px] relative rounded-[12px] shrink-0 w-full"
                data-node-id="3270:6126"
                data-name="Container"
              >
                <div
                  className="content-stretch flex gap-[12px] items-start relative shrink-0"
                  data-node-id="3270:6127"
                  data-name="Container"
                >
                  <div
                    className="bg-[#1c2230] content-stretch flex flex-col items-start overflow-clip relative rounded-[12px] shrink-0 size-[40px]"
                    data-node-id="3270:6128"
                    data-name="Container"
                  >
                    <div
                      className="grid grid-cols-[_40px] grid-rows-[_40px] h-[40px] relative shrink-0 w-full"
                      data-node-id="3270:6129"
                      data-name="Text"
                    >
                      <p
                        className="[word-break:break-word] col-1 font-display font-[700] font-bold justify-self-center leading-[24px] relative row-1 self-center shrink-0 text-[20px] text-[color:#f5f6fa] whitespace-nowrap"
                        data-node-id="3270:6130"
                      >
                        C
                      </p>
                    </div>
                  </div>
                  <div
                    className="content-stretch flex flex-col items-start relative shrink-0 w-[295.609px]"
                    data-node-id="3270:6132"
                    data-name="Container"
                  >
                    <p
                      className="[word-break:break-word] font-body font-[700] leading-[0] not-italic relative shrink-0 text-[#f4f5f7] text-[0px] whitespace-nowrap"
                      data-node-id="3270:6133"
                    >
                      <span className="leading-[20px] text-[14px]">
                        Chill Night
                      </span>
                      <span className="font-body font-[400] leading-[20px] text-[14px]">{` `}</span>
                      <span className="font-body font-[400] leading-[18px] text-[#a6afbdd1] text-[12px]">
                        v3 · changes requested
                      </span>
                    </p>
                    <div
                      className="content-stretch flex flex-col h-[24px] items-start pt-[4px] relative shrink-0 w-[295.609px]"
                      data-node-id="3270:6135"
                      data-name="Container"
                    >
                      <p
                        className="[word-break:break-word] font-body font-[400] leading-[20px] not-italic relative shrink-0 text-[13px] text-[color:#ff9a3d] whitespace-nowrap"
                        data-node-id="3270:6136"
                      >
                        Replace marketing screenshots with gameplay
                      </p>
                    </div>
                    <div
                      className="content-stretch flex flex-col items-start relative shrink-0 w-full"
                      data-node-id="3270:6138"
                      data-name="Container"
                    >
                      <p
                        className="[word-break:break-word] font-body font-[400] leading-[18px] not-italic relative shrink-0 text-[#a6afbd] text-[12px] whitespace-nowrap"
                        data-node-id="3270:6139"
                      >
                        v2 stays live while you fix it.
                      </p>
                    </div>
                  </div>
                </div>
                <DesignAction
                  className="bg-[#d61522] content-stretch flex gap-[8px] items-center justify-center min-h-[36px] px-[16px] relative rounded-[999px] shrink-0"
                  data-node-id="3270:6143"
                  data-name="Button"
                >
                  <p
                    className="[word-break:break-word] font-body font-[600] leading-[20px] not-italic relative shrink-0 text-[#f4f5f7] text-[14px] text-center whitespace-nowrap"
                    data-node-id="3270:6144"
                  >
                    Fix screenshots
                  </p>
                </DesignAction>
              </div>
            </div>
            <div
              className="content-stretch flex flex-col items-start pt-[24px] relative shrink-0 w-full"
              data-node-id="3270:6266"
              data-name="Container:margin"
            >
              <div
                className="gap-x-[24px] gap-y-[24px] grid grid-cols-[____________60px_60px_60px_60px_60px_60px_60px_60px_60px_60px_60px_60px] grid-rows-[_344px] relative shrink-0 w-full"
                data-node-id="3270:6145"
                data-name="Container"
              >
                <div
                  className="col-[1/span_8] content-stretch flex flex-col h-[209px] items-start justify-self-stretch relative row-1 self-start shrink-0"
                  data-node-id="3270:6146"
                  data-name="Section - Your games"
                >
                  <div
                    className="border-[#2b3039] border-b border-solid content-stretch flex gap-[20px] h-[39px] items-start overflow-clip relative shrink-0 w-full"
                    data-node-id="3270:6147"
                    data-name="Filter games"
                  >
                    <DesignAction
                      className="h-full relative shrink-0 w-[32.313px]"
                      data-node-id="3270:6148"
                      data-name="Button"
                    >
                      <div
                        aria-hidden
                        className="absolute bg-[#ffffff00] inset-0 pointer-events-none"
                      />
                      <p
                        className="-translate-x-1/2 [word-break:break-word] absolute font-body font-[500] leading-[20px] left-[11px] not-italic text-[#f4f5f7] text-[14px] text-center top-[8px] whitespace-nowrap"
                        data-node-id="3270:6149"
                      >{`All `}</p>
                      <p
                        className="-translate-x-1/2 [word-break:break-word] absolute font-body font-[500] leading-[20px] left-[28.14px] not-italic text-[#a6afbdd1] text-[14px] text-center top-[8px] whitespace-nowrap"
                        data-node-id="3270:6151"
                      >
                        {records.length}
                      </p>
                      <div className="absolute inset-0 pointer-events-none rounded-[inherit] shadow-[inset_0px_-2px_0px_0px_#f35b52]" />
                    </DesignAction>
                    <DesignAction
                      className="h-full relative shrink-0 w-[39.813px]"
                      data-node-id="3270:6152"
                      data-name="Button"
                    >
                      <div
                        aria-hidden
                        className="absolute bg-[#ffffff00] inset-0 pointer-events-none"
                      />
                      <p
                        className="-translate-x-1/2 [word-break:break-word] absolute font-body font-[500] leading-[20px] left-[16.5px] not-italic text-[#a6afbd] text-[14px] text-center top-[8px] whitespace-nowrap"
                        data-node-id="3270:6153"
                      >{`Live `}</p>
                      <p
                        className="-translate-x-1/2 [word-break:break-word] absolute font-body font-[500] leading-[20px] left-[37.2px] not-italic text-[#a6afbdd1] text-[14px] text-center top-[8px] whitespace-nowrap"
                        data-node-id="3270:6155"
                      >
                        {
                          records.filter(
                            (g) =>
                              g.status === "Live" || g.id === "chill-night",
                          ).length
                        }
                      </p>
                      <div className="absolute inset-0 pointer-events-none rounded-[inherit] shadow-[inset_0px_-2px_0px_0px_#00000000]" />
                    </DesignAction>
                    <DesignAction
                      className="h-full relative shrink-0 w-[75.672px]"
                      data-node-id="3270:6156"
                      data-name="Button"
                    >
                      <div
                        aria-hidden
                        className="absolute bg-[#ffffff00] inset-0 pointer-events-none"
                      />
                      <p
                        className="-translate-x-1/2 [word-break:break-word] absolute font-body font-[500] leading-[20px] left-[32.5px] not-italic text-[#a6afbd] text-[14px] text-center top-[8px] whitespace-nowrap"
                        data-node-id="3270:6157"
                      >{`In review `}</p>
                      <p
                        className="-translate-x-1/2 [word-break:break-word] absolute font-body font-[500] leading-[20px] left-[71.09px] not-italic text-[#a6afbdd1] text-[14px] text-center top-[8px] whitespace-nowrap"
                        data-node-id="3270:6159"
                      >
                        {records.filter((g) => g.status === "In review").length}
                      </p>
                      <div className="absolute inset-0 pointer-events-none rounded-[inherit] shadow-[inset_0px_-2px_0px_0px_#00000000]" />
                    </DesignAction>
                    <DesignAction
                      className="h-full relative shrink-0 w-[50.344px]"
                      data-node-id="3270:6160"
                      data-name="Button"
                    >
                      <div
                        aria-hidden
                        className="absolute bg-[#ffffff00] inset-0 pointer-events-none"
                      />
                      <p
                        className="-translate-x-1/2 [word-break:break-word] absolute font-body font-[500] leading-[20px] left-[20px] not-italic text-[#a6afbd] text-[14px] text-center top-[8px] whitespace-nowrap"
                        data-node-id="3270:6161"
                      >{`Draft `}</p>
                      <p
                        className="-translate-x-1/2 [word-break:break-word] absolute font-body font-[500] leading-[20px] left-[46.17px] not-italic text-[#a6afbdd1] text-[14px] text-center top-[8px] whitespace-nowrap"
                        data-node-id="3270:6163"
                      >
                        {records.filter((g) => g.status === "Draft").length}
                      </p>
                      <div className="absolute inset-0 pointer-events-none rounded-[inherit] shadow-[inset_0px_-2px_0px_0px_#00000000]" />
                    </DesignAction>
                  </div>
                  <div
                    className="content-stretch flex flex-col items-start pt-[4px] relative shrink-0 w-full"
                    data-node-id="3270:6210"
                    data-name="Table:margin"
                  >
                    <GameTable dashboard />
                  </div>
                </div>
                <div
                  className="border-[#2b3039] border-l border-solid col-[9/span_4] content-stretch flex flex-col h-[344px] items-start justify-self-stretch pl-[24px] relative row-1 self-start shrink-0"
                  data-node-id="3270:6211"
                  data-name="Section - Recent activity"
                >
                  <div
                    className="content-stretch flex flex-col items-start relative shrink-0 w-full"
                    data-node-id="3270:6212"
                    role="heading"
                    aria-level={2}
                    data-name="Heading 2"
                  >
                    <p
                      className="[word-break:break-word] font-body font-[600] leading-[26px] not-italic relative shrink-0 text-[#f4f5f7] text-[18px] whitespace-nowrap"
                      data-node-id="3270:6213"
                    >
                      Recent activity
                    </p>
                  </div>
                  <div
                    className="content-stretch flex flex-col items-start pt-[10px] relative shrink-0 w-full"
                    data-node-id="3270:6264"
                    data-name="Numbered List:margin"
                  >
                    <div
                      className="gap-x-[12px] gap-y-[12px] grid grid-cols-[_287px] grid-rows-[______58px_38px_38px_38px_38px_38px] relative shrink-0 w-full"
                      data-node-id="3270:6215"
                      data-name="Numbered List"
                    >
                      <div
                        className="col-1 content-stretch flex gap-[10px] items-start justify-self-stretch relative row-1 self-stretch shrink-0"
                        data-node-id="3270:6216"
                        data-name="List Item"
                      >
                        <div
                          className="content-stretch flex items-start pt-[7px] relative shrink-0"
                          data-node-id="3270:6223"
                          data-name="Text:margin"
                        >
                          <div
                            className="bg-[#a6afbdd1] relative rounded-[4px] shrink-0 size-[8px]"
                            data-node-id="3270:6217"
                            data-name="Text"
                          />
                        </div>
                        <div
                          className="content-stretch flex flex-col items-start relative shrink-0 w-[269px]"
                          data-node-id="3270:6218"
                          data-name="Container"
                        >
                          <p
                            className="[word-break:break-word] font-body font-[700] leading-[0] not-italic relative shrink-0 text-[#f4f5f7] text-[0px] w-[269px]"
                            data-node-id="3270:6219"
                          >
                            <span className="leading-[20px] text-[14px]">
                              Pixel Courier
                            </span>
                            <span className="font-body font-[400] leading-[20px] text-[14px]">{` v1 · Build uploaded by CLI agent`}</span>
                          </p>
                          <div
                            className="content-stretch flex flex-col h-[18px] items-start overflow-clip relative shrink-0 w-full"
                            data-node-id="3270:6220"
                            data-name="Container"
                          >
                            <p
                              className="[word-break:break-word] font-body font-[400] leading-[18px] not-italic relative shrink-0 text-[#a6afbd] text-[12px] whitespace-nowrap"
                              data-node-id="3270:6221"
                            >
                              Dec 19
                            </p>
                          </div>
                        </div>
                      </div>
                      <div
                        className="col-1 content-stretch flex gap-[10px] items-start justify-self-stretch relative row-2 self-stretch shrink-0"
                        data-node-id="3270:6224"
                        data-name="List Item"
                      >
                        <div
                          className="content-stretch flex items-start pt-[7px] relative shrink-0"
                          data-node-id="3270:6231"
                          data-name="Text:margin"
                        >
                          <div
                            className="bg-[#a6afbdd1] relative rounded-[4px] shrink-0 size-[8px]"
                            data-node-id="3270:6225"
                            data-name="Text"
                          />
                        </div>
                        <div
                          className="content-stretch flex flex-col items-start relative shrink-0 w-[209.828px]"
                          data-node-id="3270:6226"
                          data-name="Container"
                        >
                          <p
                            className="[word-break:break-word] font-body font-[700] leading-[0] not-italic relative shrink-0 text-[#f4f5f7] text-[0px] whitespace-nowrap"
                            data-node-id="3270:6227"
                          >
                            <span className="leading-[20px] text-[14px]">
                              Pixel Courier
                            </span>
                            <span className="font-body font-[400] leading-[20px] text-[14px]">{` v1 · Draft created`}</span>
                          </p>
                          <div
                            className="content-stretch flex flex-col h-[18px] items-start overflow-clip relative shrink-0 w-full"
                            data-node-id="3270:6228"
                            data-name="Container"
                          >
                            <p
                              className="[word-break:break-word] font-body font-[400] leading-[18px] not-italic relative shrink-0 text-[#a6afbd] text-[12px] whitespace-nowrap"
                              data-node-id="3270:6229"
                            >
                              Dec 21
                            </p>
                          </div>
                        </div>
                      </div>
                      <div
                        className="col-1 content-stretch flex gap-[10px] items-start justify-self-stretch relative row-3 self-stretch shrink-0"
                        data-node-id="3270:6232"
                        data-name="List Item"
                      >
                        <div
                          className="content-stretch flex items-start pt-[7px] relative shrink-0"
                          data-node-id="3270:6239"
                          data-name="Text:margin"
                        >
                          <div
                            className="bg-[#ff9a3d] relative rounded-[4px] shrink-0 size-[8px]"
                            data-node-id="3270:6233"
                            data-name="Text"
                          />
                        </div>
                        <div
                          className="content-stretch flex flex-col items-start relative shrink-0 w-[236.063px]"
                          data-node-id="3270:6234"
                          data-name="Container"
                        >
                          <p
                            className="[word-break:break-word] font-body font-[700] leading-[0] not-italic relative shrink-0 text-[#f4f5f7] text-[0px] whitespace-nowrap"
                            data-node-id="3270:6235"
                          >
                            <span className="leading-[20px] text-[14px]">
                              Chill Night
                            </span>
                            <span className="font-body font-[400] leading-[20px] text-[14px]">{` v3 · Changes requested`}</span>
                          </p>
                          <div
                            className="content-stretch flex flex-col h-[18px] items-start overflow-clip relative shrink-0 w-full"
                            data-node-id="3270:6236"
                            data-name="Container"
                          >
                            <p
                              className="[word-break:break-word] font-body font-[400] leading-[18px] not-italic relative shrink-0 text-[#a6afbd] text-[12px] whitespace-nowrap"
                              data-node-id="3270:6237"
                            >
                              Dec 17
                            </p>
                          </div>
                        </div>
                      </div>
                      <div
                        className="col-1 content-stretch flex gap-[10px] items-start justify-self-stretch relative row-4 self-stretch shrink-0"
                        data-node-id="3270:6240"
                        data-name="List Item"
                      >
                        <div
                          className="content-stretch flex items-start pt-[7px] relative shrink-0"
                          data-node-id="3270:6247"
                          data-name="Text:margin"
                        >
                          <div
                            className="bg-[#ff9a3d] relative rounded-[4px] shrink-0 size-[8px]"
                            data-node-id="3270:6241"
                            data-name="Text"
                          />
                        </div>
                        <div
                          className="content-stretch flex flex-col items-start relative shrink-0 w-[174.938px]"
                          data-node-id="3270:6242"
                          data-name="Container"
                        >
                          <p
                            className="[word-break:break-word] font-body font-[700] leading-[0] not-italic relative shrink-0 text-[#f4f5f7] text-[0px] whitespace-nowrap"
                            data-node-id="3270:6243"
                          >
                            <span className="leading-[20px] text-[14px]">
                              Chill Night
                            </span>
                            <span className="font-body font-[400] leading-[20px] text-[14px]">{` v3 · Submitted`}</span>
                          </p>
                          <div
                            className="content-stretch flex flex-col h-[18px] items-start overflow-clip relative shrink-0 w-full"
                            data-node-id="3270:6244"
                            data-name="Container"
                          >
                            <p
                              className="[word-break:break-word] font-body font-[400] leading-[18px] not-italic relative shrink-0 text-[#a6afbd] text-[12px] whitespace-nowrap"
                              data-node-id="3270:6245"
                            >
                              Dec 15
                            </p>
                          </div>
                        </div>
                      </div>
                      <div
                        className="col-1 content-stretch flex gap-[10px] items-start justify-self-stretch relative row-5 self-stretch shrink-0"
                        data-node-id="3270:6248"
                        data-name="List Item"
                      >
                        <div
                          className="content-stretch flex items-start pt-[7px] relative shrink-0"
                          data-node-id="3270:6255"
                          data-name="Text:margin"
                        >
                          <div
                            className="bg-[#42db8f] relative rounded-[4px] shrink-0 size-[8px]"
                            data-node-id="3270:6249"
                            data-name="Text"
                          />
                        </div>
                        <div
                          className="content-stretch flex flex-col items-start relative shrink-0 w-[214.734px]"
                          data-node-id="3270:6250"
                          data-name="Container"
                        >
                          <p
                            className="[word-break:break-word] font-body font-[700] leading-[0] not-italic relative shrink-0 text-[#f4f5f7] text-[0px] whitespace-nowrap"
                            data-node-id="3270:6251"
                          >
                            <span className="leading-[20px] text-[14px]">
                              Chill Night
                            </span>
                            <span className="font-body font-[400] leading-[20px] text-[14px]">{` v2 · Live on AZCADE`}</span>
                          </p>
                          <div
                            className="content-stretch flex flex-col h-[18px] items-start overflow-clip relative shrink-0 w-full"
                            data-node-id="3270:6252"
                            data-name="Container"
                          >
                            <p
                              className="[word-break:break-word] font-body font-[400] leading-[18px] not-italic relative shrink-0 text-[#a6afbd] text-[12px] whitespace-nowrap"
                              data-node-id="3270:6253"
                            >
                              Nov 10
                            </p>
                          </div>
                        </div>
                      </div>
                      <div
                        className="col-1 content-stretch flex gap-[10px] items-start justify-self-stretch relative row-6 self-stretch shrink-0"
                        data-node-id="3270:6256"
                        data-name="List Item"
                      >
                        <div
                          className="content-stretch flex items-start pt-[7px] relative shrink-0"
                          data-node-id="3270:6263"
                          data-name="Text:margin"
                        >
                          <div
                            className="bg-[#42db8f] relative rounded-[4px] shrink-0 size-[8px]"
                            data-node-id="3270:6257"
                            data-name="Text"
                          />
                        </div>
                        <div
                          className="content-stretch flex flex-col items-start relative shrink-0 w-[174.813px]"
                          data-node-id="3270:6258"
                          data-name="Container"
                        >
                          <p
                            className="[word-break:break-word] font-body font-[700] leading-[0] not-italic relative shrink-0 text-[#f4f5f7] text-[0px] whitespace-nowrap"
                            data-node-id="3270:6259"
                          >
                            <span className="leading-[20px] text-[14px]">
                              Chill Night
                            </span>
                            <span className="font-body font-[400] leading-[20px] text-[14px]">{` v2 · Submitted`}</span>
                          </p>
                          <div
                            className="content-stretch flex flex-col h-[18px] items-start overflow-clip relative shrink-0 w-full"
                            data-node-id="3270:6260"
                            data-name="Container"
                          >
                            <p
                              className="[word-break:break-word] font-body font-[400] leading-[18px] not-italic relative shrink-0 text-[#a6afbd] text-[12px] whitespace-nowrap"
                              data-node-id="3270:6261"
                            >
                              Nov 6
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
