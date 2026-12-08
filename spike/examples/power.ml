(* Classic staged power: the generator runs at stage 0, emits stage-1 code. *)
let square x = x * x

let rec spower n x =
  if n = 0 then .<1>.
  else if n mod 2 = 0 then .< square .~(spower (n / 2) x) >.
  else .< .~x * .~(spower (n - 1) x) >.

let power7 = .< fun x -> .~(spower 7 .<x>.) >.

let () = print_endline "power ok"
