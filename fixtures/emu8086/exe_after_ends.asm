stk segment stack
dw 8 dup(?)
stk ends
stack segment
dw 4 dup(1)
stack ends
code segment
s: mov ax, stk
mov ax, stack
mov bx, offset top
code ends
top dw 5
end s
