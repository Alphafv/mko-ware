type GenericFunction<A..., R...> = (A...) -> R...
type GenericScript = Script | LocalScript | ModuleScript
type AnyFunction = <A..., R...>(A...) -> R...
type AnyTable = { [any]: any }
type AnyArray = { any }
type BuiltIn = nil | string | number | boolean
type BooleanNumber = number
type Metamethods =
    "__index" |
    "__newindex" |
    "__call" |
    "__concat" |
    "__unm" |
    "__add" |
    "__sub" |
    "__mul" |
    "__div" |
    "__idiv" |
    "__mod" |
    "__pow" |
    "__tostring" |
    "__metatable" |
    "__eq" |
    "__lt" |
    "__le" |
    "__mode" |
    "__len" |
    "__iter" |
    "__namecall"

declare function run_on_actor_thread(target_thread: thread, source: string, ...: any): ()
declare function isparallel(): boolean
declare function getactors(): { Actor }
declare function getactorthreads(): { thread }
declare function getactorthread(actor: Actor): thread
declare function getcommchannel(id: number): BindableEvent?
declare function createcommchannel(): (number, BindableEvent)
declare function run_on_actor(actor: Actor, source: string, ...: any): ()

type CacheLibrary = {
    invalidate: (object: Instance) -> (),
    iscached: (object: Instance) -> boolean,
    cached: (object: Instance) -> boolean,
    cloneref: <T>(object: T & Instance) -> T,
    compareinstances: (object1: Instance, object2: Instance) -> boolean,
    replace: (object: Instance, newObject: Instance) -> (),
}
declare cache: CacheLibrary

declare function invalidate(object: Instance): ()
declare function iscached(object: Instance): boolean
declare function replace(object: Instance, newObject: Instance): ()
declare function cloneref<T>(object: T & Instance): T
declare function compareinstances(object1: Instance, object2: Instance): boolean

declare function checkcaller(): boolean
declare function clonefunction<A..., R...>(function_to_clone: GenericFunction<A..., R...>): GenericFunction<A..., R...>
declare function comparefunction(function1: AnyFunction, function2: AnyFunction): boolean
declare function getfunctionhash(function_to_hash: AnyFunction): string
declare function hookfunction<A..., R...>(function_to_hook: GenericFunction<A..., R...>, hook: GenericFunction<A..., R...>): GenericFunction<A..., R...>
declare function hookmetamethod<A..., R...>(object: any, metamethod_name: Metamethods | string, hook: GenericFunction<A..., R...>): GenericFunction<A..., R...>
declare function hookproto(function_to_hook: AnyFunction, proto_index: number, hook: AnyFunction, hook_proto_index: number?): AnyFunction
declare function iscclosure(func: AnyFunction): boolean
declare function isexecutorclosure(func: AnyFunction): boolean
declare function isfunctionhooked(func: AnyFunction): boolean
declare function islclosure(func: AnyFunction): boolean
declare function isnewcclosure(func: AnyFunction): boolean
declare function newcclosure<A..., R...>(function_to_wrap: GenericFunction<A..., R...>, debug_name: string?): GenericFunction<A..., R...>
declare function newlclosure<A..., R...>(function_to_wrap: GenericFunction<A..., R...>): GenericFunction<A..., R...>
declare function restorefunction(function_to_restore: AnyFunction): ()

declare function rconsoleshow(): ()
declare function rconsolename(): ()
declare function rconsolehide(): ()
declare function rconsoleprint(...: any): ()
declare function rconsolewarn(...: any): ()
declare function rconsoleinfo(...: any): ()
declare function rconsoleerror(...: any): ()
declare function rconsoleclear(): ()
declare function rconsoleinput(prompt: string): string?
declare function printconsole(text: string, color: Color3): ()

type CryptCipherMode = "CBC" | "ECB" | "CTR" | "CFB" | "OFB" | "GCM"
type CryptHashAlgorithm = string
type Base64Library = {
    encode: (data: string) -> string,
    decode: (data: string) -> string,
}
type CryptLibrary = {
    base64decode: (data: string) -> string,
    base64encode: (data: string) -> string,
    base64_decode: (data: string) -> string,
    base64_encode: (data: string) -> string,
    encrypt: (data: string, key: string, iv: string?, mode: CryptCipherMode?) -> (string, string),
    decrypt: (data: string, key: string, iv: string, mode: CryptCipherMode) -> string,
    generatebytes: (size: number) -> string,
    generatekey: () -> string,
    hash: (data: string, algorithm: CryptHashAlgorithm) -> string,
    hmac: (key: string, data: string, algorithm: CryptHashAlgorithm) -> string,
    random: (size: number) -> string,
    lz4compress: (data: string) -> string,
    lz4decompress: (data: string, size: number) -> string,
    zstdcompress: (data: string) -> string,
    zstddecompress: (data: string, size: number) -> string,
    base64: Base64Library,
}
declare crypt: CryptLibrary
declare base64: Base64Library

declare function base64encode(data: string): string
declare function base64decode(data: string): string
declare function random(size: number): string
declare function hmac(key: string, data: string, algorithm: CryptHashAlgorithm): string

type DebugInfo = {
    source: string?,
    short_src: string?,
    func: AnyFunction?,
    what: string?,
    currentline: number?,
    linedefined: number?,
    name: string?,
    nups: number?,
    numparams: number?,
    is_vararg: BooleanNumber?,
}
type DebugInfoEdit = {
    name: string?,
    source: string?,
    short_src: string?,
    currentline: number?,
}
type DebugStackFrame = {
    func: AnyFunction,
    name: string,
    source: string,
    line: number,
}
type OpiumwareDebugLibrary = {
    getrawmetatable: (object: any) -> AnyTable?,
    getmetatable: (object: any) -> AnyTable?,
    setrawmetatable: <T>(object: T, metatable: AnyTable) -> T,
    setmetatable: <T>(object: T, metatable: AnyTable) -> T,
    getregistry: () -> AnyTable,
    getreg: () -> AnyTable,
    getcallstack: ((level: number?) -> { DebugStackFrame }) & ((target_thread: thread, level: number?) -> { DebugStackFrame }),
    getstack: (level: number, index: number?) -> any,
    setstack: (level: number, index: number, value: any) -> (),
    setcallstack: (level: number, index: number, value: any) -> (),
    isvalidlevel: (level: number) -> boolean,
    validlevel: (level: number) -> boolean,
    getinfo: (func_or_level: AnyFunction | number, options: string?) -> DebugInfo,
    getfuncinfo: (func_or_level: AnyFunction | number, options: string?) -> DebugInfo,
    getfunctioninfo: (func_or_level: AnyFunction | number, options: string?) -> DebugInfo,
    setinfo: (func: AnyFunction, info: DebugInfoEdit) -> (),
    getproto: (func: AnyFunction, index: number, activated: boolean?) -> AnyFunction | { AnyFunction },
    getprotos: (func: AnyFunction, activated: boolean?) -> { AnyFunction },
    getconst: (func: AnyFunction, index: number) -> any,
    getconstant: (func: AnyFunction, index: number) -> any,
    getconsts: (func: AnyFunction) -> { any },
    getconstants: (func: AnyFunction) -> { any },
    setconst: (func: AnyFunction, index: number, value: any) -> (),
    setconsts: (func: AnyFunction, index: number, value: any) -> (),
    setconstant: (func: AnyFunction, index: number, value: any) -> (),
    setupval: (func: AnyFunction, index: number, value: any) -> (),
    setupvals: (func: AnyFunction, index: number, value: any) -> (),
    setupvalue: (func: AnyFunction, index: number, value: any) -> (),
    getupval: (func: AnyFunction, index: number) -> any,
    getupvalue: (func: AnyFunction, index: number) -> any,
    getupvals: (func: AnyFunction) -> { any },
    getupvalues: (func: AnyFunction) -> { any },
    disassemblefunction: (func: AnyFunction) -> { string },
    getfunctionbytecode: (func: AnyFunction) -> string,
    dumpfunctionbytecode: (func: AnyFunction) -> string,
}
declare debug: OpiumwareDebugLibrary & typeof(debug)

declare function getinfo(func_or_level: AnyFunction | number, options: string?): DebugInfo
declare function setinfo(func: AnyFunction, info: DebugInfoEdit): ()
declare function getstack(level: number, index: number?): any
declare getcallstack: ((level: number?) -> { DebugStackFrame }) & ((target_thread: thread, level: number?) -> { DebugStackFrame })
declare function setstack(level: number, index: number, value: any): ()
declare function isvalidlevel(level: number): boolean
declare function getupvalue(func: AnyFunction, index: number): any
declare function getupvalues(func: AnyFunction): { any }
declare function setupvalue(func: AnyFunction, index: number, value: any): ()
declare function getconstant(func: AnyFunction, index: number): any
declare function getconstants(func: AnyFunction): { any }
declare function setconstant(func: AnyFunction, index: number, value: any): ()
declare getproto: ((func: AnyFunction, index: number, activated: true) -> { AnyFunction }) & ((func: AnyFunction, index: number, activated: false?) -> AnyFunction)
declare function getprotos(func: AnyFunction, activated: boolean?): { AnyFunction }
declare function makeprotoinactive(func: AnyFunction, index: number): ()
declare function makeallprotosinactive(func: AnyFunction): ()
declare function getinstructions(func: AnyFunction): { number }
declare function disassemblefunction(func: AnyFunction): { string }
declare function getfunctionbytecode(func: AnyFunction): string

declare extern type DrawingObject with
    Visible: boolean
    ZIndex: number
    Transparency: number
    Color: Color3
    __OBJECT_EXISTS: boolean
    function Remove(self): ()
    function Destroy(self): ()
end
declare extern type DrawingLine extends DrawingObject with
    Thickness: number
    From: Vector2
    To: Vector2
end
declare extern type DrawingText extends DrawingObject with
    Text: string
    Font: number
    Size: number
    Center: boolean
    Outline: boolean
    OutlineColor: Color3
    OutlineOpacity: number
    Position: Vector2
    TextBounds: Vector2
end
declare extern type DrawingImage extends DrawingObject with
    Data: string
    Size: Vector2
    Position: Vector2
    Rounding: number
end
declare extern type DrawingCircle extends DrawingObject with
    Thickness: number
    NumSides: number
    Radius: number
    Filled: boolean
    Position: Vector2
end
declare extern type DrawingSquare extends DrawingObject with
    Thickness: number
    Size: Vector2
    Position: Vector2
    Filled: boolean
end
declare extern type DrawingQuad extends DrawingObject with
    Thickness: number
    PointA: Vector2
    PointB: Vector2
    PointC: Vector2
    PointD: Vector2
    Filled: boolean
end
declare extern type DrawingTriangle extends DrawingObject with
    Thickness: number
    PointA: Vector2
    PointB: Vector2
    PointC: Vector2
    Filled: boolean
end
declare extern type DrawingShader extends DrawingObject with
    Vertex: string
    Pixel: string
    Position: Vector2
    Size: Vector2
    function Create(self): ()
end
type DrawingFonts = {
    UI: number,
    System: number,
    Plex: number,
    Monospace: number,
}
export type DrawingNewTypes = "Line" | "Text" | "Image" | "Circle" | "Square" | "Quad" | "Triangle" | "Shader"
export type DrawingNewFunction =
    (("Line") -> DrawingLine)
    & (("Text") -> DrawingText)
    & (("Image") -> DrawingImage)
    & (("Circle") -> DrawingCircle)
    & (("Square") -> DrawingSquare)
    & (("Quad") -> DrawingQuad)
    & (("Triangle") -> DrawingTriangle)
    & (("Shader") -> DrawingShader)
export type Drawing = {
    Fonts: DrawingFonts,
    new: DrawingNewFunction,
}
declare Drawing: Drawing
declare function cleardrawcache(): ()
declare function getrenderproperty(drawing: DrawingObject, property: string): any
declare function isrenderobj(object: any): boolean
declare function setrenderproperty(drawing: DrawingObject, property: string, value: any): ()

type FunctionFilterOptions = {
    Name: string?,
    IgnoreExecutor: boolean?,
    Hash: string?,
    Environment: AnyTable?,
    StartLine: number?,
    Constants: AnyArray?,
    Upvalues: AnyArray?,
}
type TableFilterOptions = {
    Keys: AnyArray?,
    Values: AnyArray?,
    KeyValuePairs: AnyTable?,
    Metatable: AnyTable?,
}
declare getgc: ((include_tables: false?) -> { AnyFunction }) & ((include_tables: true) -> AnyArray)
declare function getgenv(): AnyTable
declare function getregistry(): AnyTable
declare function getrenv(): AnyTable
declare function gcstop(): ()
declare function fullgc(): ()
declare function gcstart(): ()
declare filtergc: (
    (filter_type: "table", filter_options: TableFilterOptions, return_one: true) -> AnyTable?
) & (
    (filter_type: "table", filter_options: TableFilterOptions, return_one: false?) -> { AnyTable }
) & (
    (filter_type: "function", filter_options: FunctionFilterOptions, return_one: true) -> AnyFunction?
) & (
    (filter_type: "function", filter_options: FunctionFilterOptions, return_one: false?) -> { AnyFunction }
)

type SaveInstanceOptions = {
    FilePath: string?,
    FileName: string?,
    [string]: any,
}
type FileSystemLibrary = {
    openfiledialog: (options: DialogOptions?) -> DialogFile?,
    openfilesdialog: (options: DialogOptions?) -> { DialogFile }?,
    openfolderdialog: (options: DialogOptions?) -> DialogFolder?,
    savefiledialog: (data: string, options: DialogOptions?) -> DialogFile?,
    loadfile: (path: string, chunkname: string?) -> (AnyFunction?, string?),
    dofile: <R...>(path: string, chunkname: string?) -> R...,
    delfolder: (path: string) -> (),
    delfile: (path: string) -> (),
    isfile: (path: string) -> boolean,
    isfolder: (path: string) -> boolean,
    makefolder: (path: string) -> (),
    appendfile: (path: string, contents: string) -> (),
    listfiles: (path: string) -> { string },
    writefile: (path: string, data: string) -> (),
    readfile: (path: string) -> string,
}
declare filesystem: FileSystemLibrary
declare fs: FileSystemLibrary

declare function appendfile(path: string, contents: string): ()
declare function delfile(path: string): ()
declare function delfolder(path: string): ()
declare function isfile(path: string): boolean
declare function isfolder(path: string): boolean
declare function listfiles(path: string): { string }
declare function loadfile(path: string, chunkname: string?): (AnyFunction?, string?)
declare function makefolder(path: string): ()
declare function readfile(path: string): string
declare function writefile(path: string, data: string): ()
declare function dofile<R...>(path: string, chunkname: string?): R...
declare function saveinstance(instance_or_options: Instance | { Instance } | SaveInstanceOptions?, file_name_or_options: string | SaveInstanceOptions?, options: SaveInstanceOptions?): ()
declare function savegame(instance_or_options: Instance | { Instance } | SaveInstanceOptions?, file_name_or_options: string | SaveInstanceOptions?, options: SaveInstanceOptions?): ()

declare function isrbxactive(): boolean
declare function mouse1click(): ()
declare function mouse1press(): ()
declare function mouse1release(): ()
declare function mouse2click(): ()
declare function mouse2press(): ()
declare function mouse2release(): ()
declare function mousemoveabs(x: number, y: number): ()
declare function mousemoverel(x: number, y: number): ()
declare function mousescroll(pixels: number): ()
declare function keypress(key_code: number): ()
declare function keyrelease(key_code: number): ()
declare function keytap(key_code: number): ()
declare function keypressmac(key_code: number): ()
declare function keyreleasemac(key_code: number): ()
declare function keytapmac(key_code: number): ()

declare function setcallbackthread(object: Instance, property: string, callback_thread: thread): ()
declare function setcallbackfunction(object: Instance, property: string, callback: AnyFunction): ()
declare function getcallbackthread(object: Instance, property: string): thread?
declare function getcallbackfunction(object: Instance, property: string): AnyFunction?
declare fireclickdetector: (
    (object: ClickDetector, distance: number?, event: ("MouseClick" | "MouseHoverEnter" | "MouseHoverLeave" | "RightMouseClick")?) -> ()
) & (
    (object: ClickDetector, event: ("MouseClick" | "MouseHoverEnter" | "MouseHoverLeave" | "RightMouseClick"), distance: number?) -> ()
)
declare function fireproximityprompt(object: ProximityPrompt): ()
declare function firetouchinterest(part: BasePart, part2: BasePart, toggle: boolean | BooleanNumber): ()
declare function gethui(): Instance
declare function getinstances(): { Instance }
declare function getnilinstances(): { Instance }
declare function getinstancelist(): AnyTable
declare function getproperties(object: Instance): { [string]: any }
declare function gethiddenproperties(object: Instance): { [string]: any }
declare function gethiddenproperty(object: Instance, property_name: string): (any, boolean)
declare function sethiddenproperty(object: Instance, property_name: string, property_value: any): boolean
declare function ishiddenproperty(object: Instance, property_name: string): boolean
declare function isnetworkowner(part: BasePart): boolean
declare function setnetworkowner(part: BasePart, automatic: boolean): ()
declare function getsimulationradius(): number
declare function setsimulationradius(radius: number, max_radius: number?): ()
declare function isscriptable(object: Instance, property: string): boolean
declare function setscriptable(object: Instance, property: string, state: boolean): boolean
declare function getcustomasset(path: string): string

declare function getrawmetatable(object: any): AnyTable?
declare function isreadonly(table: AnyTable): boolean
declare function isuntouched(table: AnyTable): boolean
declare function makereadonly(table: AnyTable): ()
declare function makewritable(table: AnyTable): ()
declare function setrawmetatable<T>(object: T, metatable: AnyTable): T
declare function setreadonly(table: AnyTable, state: boolean): ()
declare function setuntouched(object: AnyTable | thread | AnyFunction, state: boolean): ()

type DialogOptions = {
    title: string?,
    defaultPath: string?,
    suggestedName: string?,
    defaultExtension: string?,
    extensionFilter: { string }?,
}
type DialogItem = {
    GetName: (self: DialogItem) -> string,
    IsFile: (self: DialogItem) -> boolean,
    IsFolder: (self: DialogItem) -> boolean,
    Delete: (self: DialogItem) -> (),
}
type DialogFile = DialogItem & {
    Read: (self: DialogFile) -> string,
    Write: (self: DialogFile, data: string) -> (),
    Append: (self: DialogFile, data: string) -> (),
}
type DialogFolder = DialogItem & {
    List: (self: DialogFolder, recursive: boolean?) -> { DialogItem },
    MakeFolder: (self: DialogFolder, name: string) -> DialogFolder,
}
declare function openfiledialog(options: DialogOptions?): DialogFile?
declare function openfilesdialog(options: DialogOptions?): { DialogFile }?
declare function openfolderdialog(options: DialogOptions?): DialogFolder?
declare function savefiledialog(data: string, options: DialogOptions?): DialogFile?

type Request = {
    Url: string,
    Method: string?,
    Body: string?,
    Headers: { [string]: string }?,
    Cookies: { [string]: string }?,
    Timeout: number?,
    TimeoutMs: number?,
}
type Response = {
    Body: string,
    StatusCode: number,
    StatusMessage: string,
    Success: boolean,
    Headers: { [string]: string },
    Cookies: { [string]: string },
}
type HttpLibrary = {
    request: (options: Request) -> Response,
    HttpGet: ((url: string) -> string) & ((self: typeof(game), url: string) -> string),
    HttpPost: ((url: string, data: string, content_type: string?) -> string) & ((self: typeof(game), url: string, data: string, content_type: string?) -> string),
}
declare http: HttpLibrary

type ExtraDataModel = {
    HttpGet: (self: typeof(game), url: string, synchronous: boolean?) -> string,
    HttpGetAsync: (self: typeof(game), url: string, synchronous: boolean?) -> string,
    HttpPost: (self: typeof(game), url: string, data: string, content_type: string?) -> string,
    HttpPostAsync: (self: typeof(game), url: string, data: string, content_type: string?) -> string,
    GetObjects: (self: typeof(game), asset_url: string) -> { Instance },
    GetObjectsAsync: (self: typeof(game), asset_url: string) -> { Instance },
}
declare game: typeof(game) & ExtraDataModel

declare function compile(source: string, optimization_level: number): string
declare function getallthreads(): { thread }
declare function identifyexecutor(): (string, string)
declare function getcurrentthread(): thread
declare function gettenv(target_thread: thread): AnyTable
declare function getscriptfromthread(target_thread: thread): GenericScript?
declare function setclipboard(text: string): ()
declare function run_on_thread(target_thread: thread, source: string, ...: any): ()
declare function spoofscripthwid(hwid: string): ()
declare function isluau(): boolean
declare function messagebox(text: string, caption: string, flags: number?): number
declare function overridemalicious(): ()
declare function getfflag(name: string): string
declare function setfflag(name: string, value: string | number | boolean): ()
declare HttpGet: ((url: string) -> string) & ((self: typeof(game), url: string) -> string)
declare HttpPost: ((url: string, data: string, content_type: string?) -> string) & ((self: typeof(game), url: string, data: string, content_type: string?) -> string)
declare function request(options: Request): Response
declare function GetObjects(data_model: typeof(game), asset_url: string): { Instance }
declare function setnamecallmethod(method: string): ()
declare function setthreadidentity(id: number): ()
declare function getthreadidentity(): number
declare function setfpscap(fps: number): ()
declare function getfpscap(): number
declare function gethwid(): string
declare function isourthread(target_thread: thread): boolean
declare function queue_on_teleport(code: string): ()
declare function getteleportqueue(): { string }
declare function clearteleportqueue(): ()
declare function lz4compress(data: string): string
declare function lz4decompress(data: string, size: number): string
declare function zstdcompress(data: string): string
declare function zstddecompress(data: string, size: number): string
declare function decompile(target: GenericScript | AnyFunction): string
declare function getinstanceaddress(object: Instance): string
declare function setaddr(address: number, size: number, value: number): ()

declare function getcallingscript(): GenericScript?
declare function getloadedmodules(): { ModuleScript }
declare function getmodules(): { ModuleScript }
declare function getrunningscripts(): { GenericScript }
declare function getscriptbytecode(script: GenericScript): string?
declare function getscriptclosure(script: GenericScript): AnyFunction?
declare function getscripthash(script: GenericScript): string?
declare function getscripts(): { GenericScript }
declare function getsenv(script: GenericScript): AnyTable?
declare function getnamecallmethod(): string?
declare function loadstring<A...>(source: string, chunkname: string?): (((A...) -> any)?, string?)

declare extern type Connection with
    Enabled: boolean
    ForeignState: boolean
    LuaConnection: boolean
    OnceConnection: boolean
    WaitConnection: boolean
    TouchedConnection: boolean
    Function: AnyFunction?
    Thread: thread?
    function Fire(self, ...: any): ()
    function Defer(self, ...: any): ()
    function Disconnect(self): ()
    function Disable(self): ()
    function Enable(self): ()
end
type SignalArgumentInfo = {
    Name: string,
    Type: string,
}
type SignalWhitelistEntry = {
    Event: string,
    Parent: string,
    WhitelistType: number,
}
type RenderSteppedEntry = {
    Priority: number,
    Name: string,
    Foreign: boolean,
    Function: AnyFunction,
    Thread: thread,
}
type OpiumwareSignalConnection = {
    Connected: boolean,
    Disconnect: (self: OpiumwareSignalConnection) -> (),
    disconnect: (self: OpiumwareSignalConnection) -> (),
}
type OpiumwareSignal = {
    Connect: (self: OpiumwareSignal, callback: AnyFunction) -> OpiumwareSignalConnection,
    connect: (self: OpiumwareSignal, callback: AnyFunction) -> OpiumwareSignalConnection,
    Once: (self: OpiumwareSignal, callback: AnyFunction) -> OpiumwareSignalConnection,
    once: (self: OpiumwareSignal, callback: AnyFunction) -> OpiumwareSignalConnection,
    Wait: <R...>(self: OpiumwareSignal) -> R...,
    wait: <R...>(self: OpiumwareSignal) -> R...,
    Fire: (self: OpiumwareSignal, ...any) -> (),
    fire: (self: OpiumwareSignal, ...any) -> (),
}
type SignalLibrary = {
    new: () -> OpiumwareSignal,
    New: () -> OpiumwareSignal,
}
declare Signal: SignalLibrary
declare OpiumwareSignal: SignalLibrary

declare function firesignal<T...>(signal: RBXScriptSignal<T...>, ...: T...): ()
declare function defersignal<T...>(signal: RBXScriptSignal<T...>, ...: T...): ()
declare function getconnections<T...>(signal: RBXScriptSignal<T...>): { Connection }
declare function cansignalreplicate<T...>(signal: RBXScriptSignal<T...>): boolean
declare function getsignalargumentsinfo<T...>(signal: RBXScriptSignal<T...>): { SignalArgumentInfo }
declare function getsignalarguments<T...>(signal: RBXScriptSignal<T...>): { string }
declare function getsignalwhitelist(): { SignalWhitelistEntry } | false
declare function getrendersteppedlist(): { RenderSteppedEntry }
declare function replicatesignal<T...>(signal: RBXScriptSignal<T...>, ...: T...): ()

type RakNetPacketInput = buffer | string | { number }
type RakNetPacket = {
    PacketId: number,
    Size: number,
    AsBuffer: buffer,
    AsArray: { number },
    AsString: string,
    Priority: number,
    Reliability: number,
    OrderingChannel: number,
    SetData: (self: RakNetPacket, data: RakNetPacketInput) -> (),
    Block: (self: RakNetPacket) -> (),
}
type RakNetHook = (packet: RakNetPacket) -> ()
type RakNetLibrary = {
    is_enabled: () -> boolean,
    isenabled: () -> boolean,
    enabled: () -> boolean,
    add_send_hook: (callback: RakNetHook) -> RakNetHook?,
    addsendhook: (callback: RakNetHook) -> RakNetHook?,
    remove_send_hook: (callback: RakNetHook) -> (),
    removesendhook: (callback: RakNetHook) -> (),
    add_receive_hook: (callback: RakNetHook) -> RakNetHook?,
    addreceivehook: (callback: RakNetHook) -> RakNetHook?,
    remove_receive_hook: (callback: RakNetHook) -> (),
    removereceivehook: (callback: RakNetHook) -> (),
    remove_all_hooks: () -> (),
    removeallhooks: () -> (),
    send: (packet: RakNetPacketInput, priority: number, reliability: number, ordering_channel: number) -> (),
}
declare raknet: RakNetLibrary

type WebSocketOptions = {
    Headers: { [string]: string }?,
    Cookies: { [string]: string }?,
}
type WebSocketConnection = {
    Connected: boolean,
    OnMessage: RBXScriptSignal<string, boolean>,
    OnClose: RBXScriptSignal<number, string>,
    OnMsgBindable: BindableEvent,
    OnCloseBindable: BindableEvent,
    Send: (self: WebSocketConnection, message: string, is_binary: boolean?) -> (),
    Close: (self: WebSocketConnection) -> (),
}
type WebSocketLibrary = {
    connect: (url: string, options: WebSocketOptions?, timeout: number?) -> WebSocketConnection,
    Connect: (url: string, options: WebSocketOptions?, timeout: number?) -> WebSocketConnection,
}
declare ws: WebSocketLibrary
declare WS: WebSocketLibrary
declare WebSocket: WebSocketLibrary
declare Websocket: WebSocketLibrary
declare websocket: WebSocketLibrary
declare function connect(url: string, options: WebSocketOptions?, timeout: number?): WebSocketConnection

declare runonactorthread: typeof(run_on_actor_thread)
declare checkparallel: typeof(isparallel)
declare getactorstate: typeof(getactorthread)
declare getactorfromstate: typeof(getactorthread)
declare getactorfromthread: typeof(getactorthread)
declare getcommunicationchannel: typeof(getcommchannel)
declare get_comm_channel: typeof(getcommchannel)
declare get_communication_channel: typeof(getcommchannel)
declare create_comm_channel: typeof(createcommchannel)
declare createcommunicationchannel: typeof(createcommchannel)
declare create_communication_channel: typeof(createcommchannel)
declare runonactor: typeof(run_on_actor)

declare base64_encode: typeof(base64encode)
declare base64_decode: typeof(base64decode)
declare clonereference: typeof(cloneref)

declare getcaller: typeof(getcallingscript)
declare isluaclosure: typeof(islclosure)
declare issynapsefunction: typeof(isexecutorclosure)
declare isourfunction: typeof(isexecutorclosure)
declare is_our_function: typeof(isexecutorclosure)
declare is_our_closure: typeof(isexecutorclosure)
declare isopiumwareclosure: typeof(isexecutorclosure)
declare is_opiumware_closure: typeof(isexecutorclosure)
declare is_opium_closure: typeof(isexecutorclosure)
declare isourclosure: typeof(isexecutorclosure)
declare checkclosure: typeof(isexecutorclosure)
declare isexploitclosure: typeof(isexecutorclosure)
declare comparefunctions: typeof(comparefunction)
declare detourfunction: typeof(hookfunction)
declare detourfunc: typeof(hookfunction)
declare detour_function: typeof(hookfunction)
declare hookfunc: typeof(hookfunction)
declare replaceclosure: typeof(hookfunction)
declare unhookfunction: typeof(restorefunction)
declare restoreclosure: typeof(restorefunction)
declare restorefunc: typeof(restorefunction)
declare replacemetamethod: typeof(hookmetamethod)

declare getfuncinfo: typeof(getinfo)
declare getfunctioninfo: typeof(getinfo)
declare setcallstack: typeof(setstack)
declare validlevel: typeof(isvalidlevel)
declare getupvals: typeof(getupvalues)
declare getupval: typeof(getupvalue)
declare setupval: typeof(setupvalue)
declare setupvals: typeof(setupvalue)
declare getconst: typeof(getconstant)
declare getconsts: typeof(getconstants)
declare setconst: typeof(setconstant)
declare setconsts: typeof(setconstant)
declare setallprotosinactive: typeof(makeallprotosinactive)
declare setprotoinactive: typeof(makeprotoinactive)
declare dumpfunctionbytecode: typeof(getfunctionbytecode)

declare consoleprint: typeof(rconsoleprint)
declare consolewarn: typeof(rconsolewarn)
declare consoleinfo: typeof(rconsoleinfo)
declare rconsoleerr: typeof(rconsoleerror)
declare consoleerror: typeof(rconsoleerror)
declare consoleerr: typeof(rconsoleerror)
declare consoleclear: typeof(rconsoleclear)
declare rconsolereset: typeof(rconsoleclear)
declare rconsoledestroy: typeof(rconsoleclear)
declare consoleinput: typeof(rconsoleinput)
declare rprintconsole: typeof(printconsole)

declare set_namecall_method: typeof(setnamecallmethod)
declare setnamecall: typeof(setnamecallmethod)
declare set_namecall: typeof(setnamecallmethod)
declare setidentity: typeof(setthreadidentity)
declare setthreadcontext: typeof(setthreadidentity)
declare set_thread_context: typeof(setthreadidentity)
declare setthreadcapabilities: typeof(setthreadidentity)
declare set_thread_capabilities: typeof(setthreadidentity)
declare set_thread_identity: typeof(setthreadidentity)
declare getidentity: typeof(getthreadidentity)
declare getthreadcontext: typeof(getthreadidentity)
declare get_thread_context: typeof(getthreadidentity)
declare getthreadcapabilities: typeof(getthreadidentity)
declare get_thread_capabilities: typeof(getthreadidentity)
declare get_thread_identity: typeof(getthreadidentity)
declare get_instance_address: typeof(getinstanceaddress)
declare getthreadenv: typeof(gettenv)
declare get_hwid: typeof(gethwid)
declare isexecutorthread: typeof(isourthread)
declare isexecthread: typeof(isourthread)
declare is_our_thread: typeof(isourthread)
declare runonthread: typeof(run_on_thread)
declare http_request: typeof(request)
declare cleartpqueue: typeof(clearteleportqueue)
declare clear_teleport_queue: typeof(clearteleportqueue)
declare clear_queue_on_teleport: typeof(clearteleportqueue)
declare clearqueueonteleport: typeof(clearteleportqueue)
declare queueontp: typeof(queue_on_teleport)
declare queueonteleport: typeof(queue_on_teleport)
declare decompilefunction: typeof(decompile)
declare setrbxclipboard: typeof(setclipboard)
declare toclipboard: typeof(setclipboard)
declare getthreads: typeof(getallthreads)
declare getexecutorname: typeof(identifyexecutor)

declare setcallbackmember: typeof(setcallbackfunction)
declare setcallbackvalue: typeof(setcallbackfunction)
declare getcallbackvalue: typeof(getcallbackfunction)
declare getcallbackmember: typeof(getcallbackfunction)
declare firetouchtransmitter: typeof(firetouchinterest)
declare getnetworkowner: typeof(isnetworkowner)
declare getsimradius: typeof(getsimulationradius)
declare setsimradius: typeof(setsimulationradius)
declare getinstancecache: typeof(getinstancelist)
declare get_hidden_gui: typeof(gethui)

declare iswindowactive: typeof(isrbxactive)
declare isgameactive: typeof(isrbxactive)
declare keypress_mac: typeof(keypressmac)
declare keyrelease_mac: typeof(keyreleasemac)
declare keytap_mac: typeof(keytapmac)
declare keyclick: typeof(keytap)
declare keyclickmac: typeof(keytapmac)
declare keyclick_mac: typeof(keytapmac)

declare getsignalargsinfo: typeof(getsignalargumentsinfo)
declare getsignalargs: typeof(getsignalarguments)
declare getcons: typeof(getconnections)
declare getsignals: typeof(getconnections)

declare make_writable: typeof(makewritable)
declare make_readonly: typeof(makereadonly)

declare getmenv: typeof(getsenv)
declare getscriptsenv: typeof(getsenv)
declare getscriptenv: typeof(getsenv)
declare getmodulesenv: typeof(getsenv)
declare getmoduleenv: typeof(getsenv)
declare dumpstring: typeof(getscriptbytecode)
declare getscriptfunction: typeof(getscriptclosure)
declare getreg: typeof(getregistry)
declare getgarbagecollector: typeof(getgc)
declare getgenv_access: typeof(getgenv)
declare getrobloxenv: typeof(getrenv)
declare get_namecall_method: typeof(getnamecallmethod)
declare get_namecall: typeof(getnamecallmethod)
declare getnamecall: typeof(getnamecallmethod)

declare saveplace: typeof(savegame)
declare runfile: typeof(dofile)
