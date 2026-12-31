import { useStore } from "../state/store";
import { GameTable } from "../features/GameTable";
import { DesignAction, DesignField } from "../components/DesignControls";
const imgImageAzcade = "/assets/b60b3ec4979d9868.png";
const imgIcon = "/assets/fb75b56d29ce32c7.svg";
const imgIcon1 = "/assets/f5ba0b32c77deff3.svg";
const imgIcon2 = "/assets/d46a6ec1a1ba622f.svg";
const imgIcon3 = "/assets/f73345ab0d3da213.svg";
const imgIcon4 = "/assets/8879e0c544fa60f0.svg";

export default function Component06YourGames() {
  const records = useStore((s) => s.games);
  return (
    <div
      className="bg-[#0e1014] content-stretch flex flex-col items-start relative size-full"
      data-node-id="3270:6267"
      data-name="06 Your games"
    >
      <div
        className="grid grid-cols-[__232px_1048px] grid-rows-[_800px] h-[800px] min-h-[800px] relative shrink-0 w-[1280px]"
        data-node-id="3270:6270"
        data-name="Body"
      >
        <aside
          className="bg-[#0e1014] border-[#2b3039] border-r border-solid col-1 content-stretch flex flex-col gap-[4px] h-[800px] items-start justify-self-stretch px-[14px] py-[20px] relative row-1 self-start shrink-0"
          data-node-id="3270:6271"
          data-name="Sidebar - Studio"
        >
          <DesignAction
            className="content-stretch flex gap-[12px] h-[38px] items-center pb-[18px] px-[8px] relative shrink-0 w-[203px]"
            data-node-id="3270:6272"
            data-name="Link"
          >
            <div
              className="h-[16px] relative shrink-0 w-[87.109px]"
              data-node-id="3270:6273"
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
              data-node-id="3270:6274"
              data-name="Text"
            >
              <p
                className="[word-break:break-word] font-body font-[500] leading-[20px] not-italic relative shrink-0 text-[#a6afbd] text-[14px] whitespace-nowrap"
                data-node-id="3270:6275"
              >
                Studio
              </p>
            </div>
          </DesignAction>
          <nav
            className="gap-x-[2px] gap-y-[2px] grid grid-cols-[_203px] grid-rows-[____42px_42px_64px_42px] relative shrink-0 w-full"
            data-node-id="3270:6277"
            data-name="Navigation"
          >
            <DesignAction
              className="col-1 content-stretch flex gap-[12px] items-center justify-self-stretch px-[12px] py-[10px] relative rounded-[12px] row-1 self-stretch shrink-0"
              data-node-id="3270:6278"
              data-name="Link"
            >
              <div
                className="relative shrink-0 size-[20px]"
                data-node-id="3270:6279"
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
                data-node-id="3270:6282"
                data-name="Text"
              >
                <p
                  className="[word-break:break-word] font-body font-[500] leading-[22px] not-italic relative shrink-0 text-[#a6afbd] text-[15px] whitespace-nowrap"
                  data-node-id="3270:6283"
                >
                  Dashboard
                </p>
              </div>
            </DesignAction>
            <DesignAction
              className="bg-[#15181e] col-1 content-stretch flex gap-[12px] items-center justify-self-stretch px-[12px] py-[10px] relative rounded-[12px] row-2 self-stretch shrink-0"
              data-node-id="3270:6285"
              data-name="Link"
            >
              <div
                className="relative shrink-0 size-[20px]"
                data-node-id="3270:6286"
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
                data-node-id="3270:6291"
                data-name="Text"
              >
                <p
                  className="[word-break:break-word] font-body font-[500] leading-[22px] not-italic relative shrink-0 text-[#f4f5f7] text-[15px] whitespace-nowrap"
                  data-node-id="3270:6292"
                >
                  Games
                </p>
              </div>
              <div
                className="content-stretch flex flex-[1_0_0] items-start justify-end min-w-px relative"
                data-node-id="3270:6296"
                data-name="Text:align"
              >
                <div
                  className="bg-[#20242c] content-stretch flex flex-col items-start px-[8px] py-px relative rounded-[999px] shrink-0"
                  data-node-id="3270:6293"
                  data-name="Text"
                >
                  <p
                    className="[word-break:break-word] font-body font-[700] leading-[18px] not-italic relative shrink-0 text-[#f4f5f7] text-[13px] whitespace-nowrap"
                    data-node-id="3270:6294"
                  >
                    {records.length}
                  </p>
                </div>
              </div>
            </DesignAction>
            <DesignAction
              className="col-1 content-stretch flex gap-[12px] items-center justify-self-stretch px-[12px] py-[10px] relative rounded-[12px] row-3 self-stretch shrink-0"
              data-node-id="3270:6297"
              data-name="Link"
            >
              <div
                className="relative shrink-0 size-[20px]"
                data-node-id="3270:6298"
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
                data-node-id="3270:6301"
                data-name="Text"
              >
                <p
                  className="[word-break:break-word] font-body font-[500] leading-[22px] not-italic relative shrink-0 text-[#a6afbd] text-[15px] w-[147px]"
                  data-node-id="3270:6302"
                >{`Analytics & payouts`}</p>
              </div>
            </DesignAction>
            <DesignAction
              className="col-1 content-stretch flex gap-[12px] items-center justify-self-stretch px-[12px] py-[10px] relative rounded-[12px] row-4 self-stretch shrink-0"
              data-node-id="3270:6303"
              data-name="Link"
            >
              <div
                className="relative shrink-0 size-[20px]"
                data-node-id="3270:6304"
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
                data-node-id="3270:6306"
                data-name="Text"
              >
                <p
                  className="[word-break:break-word] font-body font-[500] leading-[22px] not-italic relative shrink-0 text-[#a6afbd] text-[15px] whitespace-nowrap"
                  data-node-id="3270:6307"
                >
                  Builder tools
                </p>
              </div>
            </DesignAction>
          </nav>
          <div
            className="content-stretch flex flex-[1_0_0] flex-col gap-[10px] items-start justify-end min-h-px relative w-full"
            data-node-id="3270:6330"
            data-name="Help and account"
          >
            <DesignAction
              className="content-stretch flex gap-[12px] h-[42px] items-center px-[12px] py-[10px] relative rounded-[12px] shrink-0 w-full"
              data-node-id="3270:6308"
              data-name="Help · Publishing guide"
            >
              <div
                className="relative shrink-0 size-[20px]"
                data-node-id="3270:6309"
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
                data-node-id="3270:6312"
                data-name="Text"
              >
                <p
                  className="[word-break:break-word] font-body font-[500] leading-[22px] not-italic relative shrink-0 text-[#a6afbd] text-[15px] whitespace-nowrap"
                  data-node-id="3270:6313"
                >
                  Publishing guide
                </p>
              </div>
            </DesignAction>
            <div
              className="border-[#2b3039] border-solid border-t h-[93px] relative shrink-0 w-full"
              data-node-id="3270:6314"
              data-name="Container"
            >
              <DesignAction
                className="absolute content-stretch flex flex-col h-[22px] items-start left-0 top-[14px] w-[203px]"
                data-node-id="3270:6315"
                data-name="Link"
              >
                <p
                  className="[word-break:break-word] font-body font-[400] font-normal leading-[22px] relative shrink-0 text-[#f38680] text-[13px] whitespace-nowrap"
                  data-node-id="3270:6316"
                  style={{ fontVariationSettings: '"CTGR" 0, "wdth" 100' }}
                >
                  ← View the store
                </p>
              </DesignAction>
              <DesignAction
                className="absolute content-stretch flex gap-[10px] items-center left-[-6px] p-[6px] rounded-[12px] top-[40px] w-[215px]"
                data-node-id="3270:6318"
                data-name="Link"
              >
                <div
                  className="bg-[#f35b52] grid grid-cols-[_32px] grid-rows-[_32px] relative rounded-[16px] shrink-0 size-[32px]"
                  data-node-id="3270:6319"
                  data-name="Text"
                >
                  <p
                    className="[word-break:break-word] col-1 font-body font-[800] justify-self-center leading-[22px] not-italic relative row-1 self-center shrink-0 text-[15px] text-[color:#200b10] whitespace-nowrap"
                    data-node-id="3270:6320"
                  >
                    M
                  </p>
                </div>
                <div
                  className="content-stretch flex flex-col items-start relative shrink-0 w-[155.547px]"
                  data-node-id="3270:6322"
                  data-name="Container"
                >
                  <p
                    className="[word-break:break-word] font-body font-[700] leading-[22px] not-italic relative shrink-0 text-[#f4f5f7] text-[12px] tracking-[-1%] w-full"
                    data-node-id="3270:6323"
                  >
                    maker@studio.example
                  </p>
                  <div
                    className="content-stretch flex flex-col h-[18px] items-start overflow-clip relative shrink-0 w-full"
                    data-node-id="3270:6325"
                    data-name="Container"
                  >
                    <p
                      className="[word-break:break-word] font-body font-[400] leading-[18px] not-italic relative shrink-0 text-[#a6afbd] text-[13px] whitespace-nowrap"
                      data-node-id="3270:6326"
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
          data-node-id="3270:6331"
          data-name="Container"
        >
          <main
            className="content-stretch flex flex-col items-start max-w-[1180px] pb-[64px] pt-[32px] px-[32px] relative shrink-0 w-full"
            data-node-id="3270:6332"
            data-name="Main Content"
          >
            <div
              className="content-stretch flex items-start justify-between relative shrink-0 w-full"
              data-node-id="3270:6333"
              data-name="Container"
            >
              <div
                className="content-stretch flex flex-col items-start relative shrink-0 w-[83.313px]"
                data-node-id="3270:6334"
                data-name="Container"
              >
                <div
                  className="content-stretch flex flex-col items-start relative shrink-0 w-full"
                  data-node-id="3270:6335"
                  role="heading"
                  aria-level={1}
                  data-name="Heading 1"
                >
                  <p
                    className="[word-break:break-word] font-body font-[600] leading-[32px] not-italic relative shrink-0 text-[#f4f5f7] text-[24px] whitespace-nowrap"
                    data-node-id="3270:6336"
                  >
                    Games
                  </p>
                </div>
                <div
                  className="content-stretch flex flex-col h-[28px] items-start max-w-[720px] pt-[8px] relative shrink-0 w-[83.313px]"
                  data-node-id="3270:6338"
                  data-name="Paragraph"
                >
                  <p
                    className="[word-break:break-word] font-body font-[400] leading-[20px] not-italic relative shrink-0 text-[#a6afbd] text-[14px] whitespace-nowrap"
                    data-node-id="3270:6339"
                  >
                    {records.length} games
                  </p>
                </div>
              </div>
              <DesignAction
                className="border border-[#53575f] border-solid content-stretch flex gap-[8px] items-center justify-center min-h-[44px] px-[20px] relative rounded-[999px] shrink-0"
                data-node-id="3270:6342"
                data-name="Link"
              >
                <p
                  className="[word-break:break-word] font-body font-[600] leading-[20px] not-italic relative shrink-0 text-[#f4f5f7] text-[14px] whitespace-nowrap"
                  data-node-id="3270:6343"
                >
                  Create game
                </p>
              </DesignAction>
            </div>
            <div
              className="content-stretch flex flex-col items-start pt-[24px] relative shrink-0 w-full"
              data-node-id="3270:6402"
              data-name="Table:margin"
            >
              <GameTable />
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
