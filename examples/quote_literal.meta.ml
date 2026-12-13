(* A string literal and a code literal, side by side. *)
let greeting name = "hello, " ^ name ^ "!"
let succ_code x = .< .~x + 1 >.

(* Two interpolations into one literal. *)
let add_code x y = .< .~x * 10 + .~y >.

(* A literal built inside a library call: letl binds the code to a variable. *)
let square x = Codelib.letl x (fun t -> .< .~t * .~t >.)

(* A literal that holds a literal: x : int code code. *)
let nested_code x = .< .< .~(.~x) + 1 >. >.
